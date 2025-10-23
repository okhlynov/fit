/**
 * Sync Service
 * Orchestrates synchronization between local and remote repositories
 */

import { FileChange } from "../../domain/models/FileChange";
import { SyncState, SyncStatus } from "../../domain/models/SyncState";
import { SyncResult } from "../../domain/models/SyncResult";
import { ILocalRepository } from "../../domain/repositories/ILocalRepository";
import { IGitRepository, GitTreeNode } from "../../domain/repositories/IGitRepository";
import { ConflictResolverService } from "./ConflictResolverService";
import { getFileEncoding } from "../../shared/utils";

export interface SyncStateStore {
    localSha: Record<string, string>;
    remoteSha: Record<string, string>;
    remoteCommitSha: string | null;
}

export interface SyncProgressCallback {
    onMessage(message: string): void;
}

export class SyncService {
    private localRepo: ILocalRepository;
    private gitRepo: IGitRepository;
    private conflictResolver: ConflictResolverService;
    private stateStore: SyncStateStore;
    private branch: string;
    private deviceName: string;

    constructor(
        localRepo: ILocalRepository,
        gitRepo: IGitRepository,
        branch: string,
        deviceName: string,
        initialState?: SyncStateStore
    ) {
        this.localRepo = localRepo;
        this.gitRepo = gitRepo;
        this.branch = branch;
        this.deviceName = deviceName;
        this.conflictResolver = new ConflictResolverService(localRepo, gitRepo);
        this.stateStore = initialState || {
            localSha: {},
            remoteSha: {},
            remoteCommitSha: null,
        };
    }

    /**
     * Analyze current sync state
     */
    async analyzeSyncState(): Promise<SyncState> {
        // Get current local state
        const currentLocalSha = await this.localRepo.computeAllFileShas();
        const localChanges = this.localRepo.detectLocalChanges(
            currentLocalSha,
            this.stateStore.localSha
        );

        // Get current remote state
        const remoteState = await this.gitRepo.getRemoteState(this.branch);
        const remoteChanges = this.gitRepo.detectRemoteChanges(
            remoteState.fileShas,
            this.stateStore.remoteSha
        );

        // Detect conflicts
        const conflicts = this.conflictResolver.detectConflicts(
            localChanges,
            remoteChanges
        );

        // Determine sync status
        let status: SyncStatus;
        if (localChanges.length === 0 && remoteChanges.length === 0) {
            status = "in_sync";
        } else if (localChanges.length > 0 && remoteChanges.length === 0) {
            status = "local_ahead";
        } else if (localChanges.length === 0 && remoteChanges.length > 0) {
            status = "remote_ahead";
        } else if (conflicts.length === 0) {
            status = "diverged_compatible";
        } else {
            status = "diverged_conflicted";
        }

        return new SyncState({
            status,
            localChanges,
            remoteChanges,
            conflicts,
            localCommitSha: this.stateStore.remoteCommitSha || undefined,
            remoteCommitSha: remoteState.commitSha,
        });
    }

    /**
     * Perform full synchronization
     */
    async sync(progress?: SyncProgressCallback): Promise<SyncResult> {
        const startTime = new Date();
        progress?.onMessage("Analyzing sync state...");

        const syncState = await this.analyzeSyncState();

        let result: SyncResult;

        if (syncState.isInSync()) {
            result = new SyncResult({
                operationType: "bidirectional",
                success: true,
                startTime,
                endTime: new Date(),
            });
            progress?.onMessage("Already in sync");
        } else if (syncState.status === "local_ahead") {
            result = await this.push(syncState, progress);
        } else if (syncState.status === "remote_ahead") {
            result = await this.pull(syncState, progress);
        } else if (syncState.status === "diverged_compatible") {
            result = await this.bidirectionalSync(syncState, progress);
        } else {
            result = await this.syncWithConflicts(syncState, progress);
        }

        result.endTime = new Date();
        return result;
    }

    /**
     * Push local changes to remote
     */
    async push(
        syncState: SyncState,
        progress?: SyncProgressCallback
    ): Promise<SyncResult> {
        const result = new SyncResult({
            operationType: "push",
            startTime: new Date(),
        });

        progress?.onMessage("Uploading local changes...");

        try {
            const remoteState = await this.gitRepo.getRemoteState(this.branch);
            const treeNodes = await this.gitRepo.getTreeNodes(
                remoteState.treeSha
            );

            // Create tree nodes for local changes
            const newTreeNodes = await this.createTreeNodesFromChanges(
                syncState.localChanges,
                treeNodes
            );

            if (newTreeNodes.length === 0) {
                progress?.onMessage("No changes to push");
                result.success = true;
                return result;
            }

            // Create new tree
            const newTreeSha = await this.gitRepo.createTree(
                newTreeNodes,
                remoteState.treeSha
            );

            // Create commit
            const commitMessage = `Push from ${this.deviceName} at ${new Date().toLocaleString()}`;
            const newCommitSha = await this.gitRepo.createCommit(
                newTreeSha,
                remoteState.commitSha,
                commitMessage
            );

            // Update branch
            await this.gitRepo.updateBranchRef(this.branch, newCommitSha);

            // Update state
            const newRemoteState = await this.gitRepo.getRemoteState(this.branch);
            await this.updateState(newRemoteState);

            // Record operations
            for (const change of syncState.localChanges) {
                result.addFileOperation({
                    path: change.path,
                    operation: change.status,
                    success: true,
                });
            }

            progress?.onMessage("Push successful");
            result.success = true;
        } catch (error: any) {
            result.success = false;
            result.errors.push(error.message);
            progress?.onMessage(`Push failed: ${error.message}`);
        }

        return result;
    }

    /**
     * Pull remote changes to local
     */
    async pull(
        syncState: SyncState,
        progress?: SyncProgressCallback
    ): Promise<SyncResult> {
        const result = new SyncResult({
            operationType: "pull",
            startTime: new Date(),
        });

        progress?.onMessage("Downloading remote changes...");

        try {
            const remoteState = await this.gitRepo.getRemoteState(this.branch);

            // Prepare files to write and delete
            const filesToWrite: Array<{
                path: string;
                content: string;
                encoding: "base64" | "utf-8";
            }> = [];
            const filesToDelete: string[] = [];

            for (const change of syncState.remoteChanges) {
                if (change.isDeleted()) {
                    filesToDelete.push(change.path);
                } else {
                    const sha = remoteState.fileShas[change.path];
                    if (sha) {
                        const blob = await this.gitRepo.getBlob(sha);
                        filesToWrite.push({
                            path: change.path,
                            content: blob.content,
                            encoding: blob.encoding,
                        });
                    }
                }
            }

            // Execute batch update
            const operations = await this.localRepo.batchUpdate(
                filesToWrite,
                filesToDelete
            );

            // Update state
            await this.updateState(remoteState);

            // Record operations
            for (const op of operations) {
                result.addFileOperation({
                    path: op.path,
                    operation: op.operation,
                    success: op.success,
                    error: op.error,
                });
            }

            progress?.onMessage("Pull successful");
            result.success = operations.every((op) => op.success);
        } catch (error: any) {
            result.success = false;
            result.errors.push(error.message);
            progress?.onMessage(`Pull failed: ${error.message}`);
        }

        return result;
    }

    /**
     * Bidirectional sync (no conflicts)
     */
    async bidirectionalSync(
        syncState: SyncState,
        progress?: SyncProgressCallback
    ): Promise<SyncResult> {
        const result = new SyncResult({
            operationType: "bidirectional",
            startTime: new Date(),
        });

        try {
            // First push local changes
            progress?.onMessage("Uploading local changes...");
            const pushResult = await this.push(syncState, progress);
            result.fileOperations.push(...pushResult.fileOperations);
            result.errors.push(...pushResult.errors);

            if (!pushResult.success) {
                result.success = false;
                return result;
            }

            // Then pull remote changes
            progress?.onMessage("Downloading remote changes...");
            const pullSyncState = await this.analyzeSyncState();
            const pullResult = await this.pull(pullSyncState, progress);
            result.fileOperations.push(...pullResult.fileOperations);
            result.errors.push(...pullResult.errors);

            result.success = pullResult.success;
            progress?.onMessage("Bidirectional sync successful");
        } catch (error: any) {
            result.success = false;
            result.errors.push(error.message);
            progress?.onMessage(`Sync failed: ${error.message}`);
        }

        return result;
    }

    /**
     * Sync with conflicts
     */
    async syncWithConflicts(
        syncState: SyncState,
        progress?: SyncProgressCallback
    ): Promise<SyncResult> {
        const result = new SyncResult({
            operationType: "bidirectional",
            startTime: new Date(),
        });

        try {
            progress?.onMessage("Resolving conflicts...");

            const remoteState = await this.gitRepo.getRemoteState(this.branch);

            // Resolve conflicts
            const resolutions = await this.conflictResolver.resolveConflicts(
                syncState.conflicts,
                remoteState.fileShas
            );

            const unresolvedConflicts = resolutions.filter((r) => !r.resolved);
            result.conflictsResolved = resolutions.filter((r) => r.resolved).length;

            // Filter remote changes to exclude unresolved conflicts
            const remoteChangesToApply =
                this.conflictResolver.filterNonConflictingChangesWithResolution(
                    syncState.remoteChanges,
                    syncState.conflicts,
                    resolutions
                );

            // Always push all local changes (even conflicted ones for user to resolve later)
            const localChangesToPush = syncState.localChanges;

            // Apply remote changes
            const filesToWrite: Array<{
                path: string;
                content: string;
                encoding: "base64" | "utf-8";
            }> = [];
            const filesToDelete: string[] = [];

            for (const change of remoteChangesToApply) {
                if (change.isDeleted()) {
                    filesToDelete.push(change.path);
                } else {
                    const sha = remoteState.fileShas[change.path];
                    if (sha) {
                        const blob = await this.gitRepo.getBlob(sha);
                        filesToWrite.push({
                            path: change.path,
                            content: blob.content,
                            encoding: blob.encoding,
                        });
                    }
                }
            }

            progress?.onMessage("Uploading local changes...");

            // Push local changes
            const treeNodes = await this.gitRepo.getTreeNodes(remoteState.treeSha);
            const newTreeNodes = await this.createTreeNodesFromChanges(
                localChangesToPush,
                treeNodes
            );

            if (newTreeNodes.length > 0) {
                const newTreeSha = await this.gitRepo.createTree(
                    newTreeNodes,
                    remoteState.treeSha
                );
                const commitMessage = `Sync from ${this.deviceName} at ${new Date().toLocaleString()} (with conflicts)`;
                const newCommitSha = await this.gitRepo.createCommit(
                    newTreeSha,
                    remoteState.commitSha,
                    commitMessage
                );
                await this.gitRepo.updateBranchRef(this.branch, newCommitSha);
            }

            progress?.onMessage("Writing remote changes to local...");

            // Apply local updates
            const operations = await this.localRepo.batchUpdate(
                filesToWrite,
                filesToDelete
            );

            // Update state
            const finalRemoteState = await this.gitRepo.getRemoteState(this.branch);
            await this.updateState(finalRemoteState);

            // Record operations
            for (const op of operations) {
                result.addFileOperation({
                    path: op.path,
                    operation: op.operation,
                    success: op.success,
                    error: op.error,
                });
            }

            result.success = operations.every((op) => op.success);

            if (unresolvedConflicts.length > 0) {
                progress?.onMessage(
                    `Synced with ${unresolvedConflicts.length} unresolved conflicts (see _fit/)`
                );
            } else {
                progress?.onMessage("Sync successful with conflicts resolved");
            }
        } catch (error: any) {
            result.success = false;
            result.errors.push(error.message);
            progress?.onMessage(`Sync failed: ${error.message}`);
        }

        return result;
    }

    /**
     * Create tree nodes from file changes
     */
    private async createTreeNodesFromChanges(
        changes: FileChange[],
        existingTree: GitTreeNode[]
    ): Promise<GitTreeNode[]> {
        const treeNodes: GitTreeNode[] = [];

        for (const change of changes) {
            if (change.isDeleted()) {
                // Skip if file doesn't exist in remote tree
                if (!existingTree.some((node) => node.path === change.path)) {
                    continue;
                }

                treeNodes.push({
                    path: change.path,
                    mode: "100644",
                    type: "blob",
                    sha: null, // null SHA means deletion
                });
            } else {
                // Read file and create blob
                const localFile = await this.localRepo.readFile(change.path);
                const encoding = getFileEncoding(change.path);

                const blobSha = await this.gitRepo.createBlob(
                    localFile.content,
                    encoding
                );

                // Skip if same as remote
                const existingNode = existingTree.find(
                    (node) => node.path === change.path
                );
                if (existingNode && existingNode.sha === blobSha) {
                    continue;
                }

                treeNodes.push({
                    path: change.path,
                    mode: "100644",
                    type: "blob",
                    sha: blobSha,
                });
            }
        }

        return treeNodes;
    }

    /**
     * Update state store
     */
    private async updateState(
        remoteState: { commitSha: string; fileShas: Record<string, string> }
    ): Promise<void> {
        const currentLocalSha = await this.localRepo.computeAllFileShas();

        this.stateStore = {
            localSha: currentLocalSha,
            remoteSha: remoteState.fileShas,
            remoteCommitSha: remoteState.commitSha,
        };
    }

    /**
     * Get current state store
     */
    getStateStore(): SyncStateStore {
        return { ...this.stateStore };
    }
}
