/**
 * Git Repository Adapter
 *
 * Wraps IGitRepository to implement the unified IRepository interface.
 * Hides git-specific operations (blobs, trees, commits) behind high-level interface.
 */

import {
    IRepository,
    RepositoryFile,
    FileOperationResult,
    RepositoryInfo,
    RepositoryState,
} from "../../domain/repositories/IRepository";
import { IGitRepository, GitTreeNode } from "../../domain/repositories/IGitRepository";
import { FileChange } from "../../domain/models/FileChange";
import { getFileEncoding } from "../../shared/utils";

export class GitRepositoryAdapter implements IRepository {
    private gitRepo: IGitRepository;
    private branch: string;
    private repositoryName: string;
    private deviceName: string;

    // Cache for current state
    private currentCommitSha: string | null = null;
    private currentTreeSha: string | null = null;
    private currentFileHashes: Record<string, string> = {};

    constructor(
        gitRepo: IGitRepository,
        branch: string,
        repositoryName: string,
        deviceName: string = "Unknown"
    ) {
        this.gitRepo = gitRepo;
        this.branch = branch;
        this.repositoryName = repositoryName;
        this.deviceName = deviceName;
    }

    async getInfo(): Promise<RepositoryInfo> {
        return {
            type: "git",
            name: this.repositoryName,
            location: `${this.repositoryName}/${this.branch}`,
        };
    }

    async readFile(path: string): Promise<RepositoryFile> {
        // Get current state to find file hash
        await this.refreshState();

        const hash = this.currentFileHashes[path];
        if (!hash) {
            return {
                path,
                content: "",
                encoding: "utf-8",
                hash: "",
                exists: false,
            };
        }

        // Fetch blob content
        const blob = await this.gitRepo.getBlob(hash);
        return {
            path,
            content: blob.content,
            encoding: blob.encoding,
            hash: blob.sha,
            exists: true,
        };
    }

    async writeFile(
        path: string,
        content: string,
        encoding: "base64" | "utf-8"
    ): Promise<FileOperationResult> {
        try {
            // For git repos, writing is deferred until commit()
            // We'll just validate that content can be created as a blob
            await this.gitRepo.createBlob(content, encoding);

            // Check if file exists in current state
            await this.refreshState();
            const exists = path in this.currentFileHashes;

            return {
                path,
                operation: exists ? "modified" : "created",
                success: true,
            };
        } catch (error: any) {
            return {
                path,
                operation: "created",
                success: false,
                error: error.message,
            };
        }
    }

    async deleteFile(path: string): Promise<FileOperationResult> {
        try {
            // For git repos, deletion is deferred until commit()
            // Just verify file exists
            await this.refreshState();
            if (!(path in this.currentFileHashes)) {
                throw new Error(`File ${path} does not exist`);
            }

            return {
                path,
                operation: "deleted",
                success: true,
            };
        } catch (error: any) {
            return {
                path,
                operation: "deleted",
                success: false,
                error: error.message,
            };
        }
    }

    async fileExists(path: string): Promise<boolean> {
        await this.refreshState();
        return path in this.currentFileHashes;
    }

    async listFiles(excludePatterns?: string[]): Promise<string[]> {
        await this.refreshState();
        const allFiles = Object.keys(this.currentFileHashes);

        if (!excludePatterns || excludePatterns.length === 0) {
            return allFiles;
        }

        return allFiles.filter((path) => {
            return !excludePatterns.some((pattern) => path.startsWith(pattern));
        });
    }

    async computeFileHash(path: string): Promise<string> {
        await this.refreshState();
        return this.currentFileHashes[path] || "";
    }

    async computeAllFileHashes(
        excludePatterns?: string[]
    ): Promise<Record<string, string>> {
        await this.refreshState();

        if (!excludePatterns || excludePatterns.length === 0) {
            return { ...this.currentFileHashes };
        }

        const filtered: Record<string, string> = {};
        for (const [path, hash] of Object.entries(this.currentFileHashes)) {
            if (!excludePatterns.some((pattern) => path.startsWith(pattern))) {
                filtered[path] = hash;
            }
        }
        return filtered;
    }

    async batchUpdate(
        filesToWrite: Array<{
            path: string;
            content: string;
            encoding: "base64" | "utf-8";
        }>,
        filesToDelete: string[]
    ): Promise<FileOperationResult[]> {
        const results: FileOperationResult[] = [];

        // Create blobs for all files to write
        const writePromises = filesToWrite.map(async (file) => {
            return this.writeFile(file.path, file.content, file.encoding);
        });

        // Process deletions
        const deletePromises = filesToDelete.map(async (path) => {
            return this.deleteFile(path);
        });

        const allResults = await Promise.all([...writePromises, ...deletePromises]);
        results.push(...allResults);

        // Commit all changes
        const message = `Batch update: ${filesToWrite.length} written, ${filesToDelete.length} deleted`;
        await this.commitChanges(filesToWrite, filesToDelete, message);

        return results;
    }

    detectChanges(
        currentState: Record<string, string>,
        previousState: Record<string, string>
    ): FileChange[] {
        return this.gitRepo.detectRemoteChanges(currentState, previousState);
    }

    async getState(excludePatterns?: string[]): Promise<RepositoryState> {
        await this.refreshState();

        let fileHashes = { ...this.currentFileHashes };

        if (excludePatterns && excludePatterns.length > 0) {
            const filtered: Record<string, string> = {};
            for (const [path, hash] of Object.entries(fileHashes)) {
                if (!excludePatterns.some((pattern) => path.startsWith(pattern))) {
                    filtered[path] = hash;
                }
            }
            fileHashes = filtered;
        }

        return {
            fileHashes,
            version: this.currentCommitSha || undefined,
        };
    }

    /**
     * Commit changes to git repository
     * This performs the git-specific operations (create tree, create commit, update ref)
     */
    async commit(message: string): Promise<string> {
        // For now, this is a no-op since git commits require specific changes
        // The real commit happens in commitChanges()
        await this.refreshState();
        return this.currentCommitSha || "";
    }

    async createBackup(path: string, backupDir: string): Promise<void> {
        // For git repos, backup means reading from remote and storing elsewhere
        // This is typically handled by the sync service
        const file = await this.readFile(path);
        if (!file.exists) {
            throw new Error(`Cannot backup ${path}: file does not exist`);
        }
        // Backup would be written to another repository or local storage
    }

    async ensureDirectoryExists(path: string): Promise<void> {
        // Git doesn't have directories, only files with paths
        // This is a no-op for git repositories
    }

    /**
     * Internal: Refresh state from remote
     */
    private async refreshState(): Promise<void> {
        const remoteState = await this.gitRepo.getRemoteState(this.branch);
        this.currentCommitSha = remoteState.commitSha;
        this.currentTreeSha = remoteState.treeSha;
        this.currentFileHashes = remoteState.fileShas;
    }

    /**
     * Internal: Commit specific changes to git
     * This is where git-specific blob/tree/commit operations happen
     */
    private async commitChanges(
        filesToWrite: Array<{
            path: string;
            content: string;
            encoding: "base64" | "utf-8";
        }>,
        filesToDelete: string[],
        message: string
    ): Promise<string> {
        await this.refreshState();

        // Get existing tree nodes
        const treeNodes = await this.gitRepo.getTreeNodes(this.currentTreeSha!);

        // Create new tree nodes
        const newTreeNodes: GitTreeNode[] = [];

        // Process files to write
        for (const file of filesToWrite) {
            const blobSha = await this.gitRepo.createBlob(file.content, file.encoding);

            // Check if same as existing
            const existing = treeNodes.find((n) => n.path === file.path);
            if (existing && existing.sha === blobSha) {
                continue; // No change
            }

            newTreeNodes.push({
                path: file.path,
                mode: "100644",
                type: "blob",
                sha: blobSha,
            });
        }

        // Process files to delete
        for (const path of filesToDelete) {
            // Only delete if exists in current tree
            if (!treeNodes.some((n) => n.path === path)) {
                continue;
            }

            newTreeNodes.push({
                path,
                mode: "100644",
                type: "blob",
                sha: null, // null means deletion
            });
        }

        if (newTreeNodes.length === 0) {
            return this.currentCommitSha!; // No changes
        }

        // Create tree, commit, and update ref
        const newTreeSha = await this.gitRepo.createTree(
            newTreeNodes,
            this.currentTreeSha!
        );
        const newCommitSha = await this.gitRepo.createCommit(
            newTreeSha,
            this.currentCommitSha!,
            message
        );
        await this.gitRepo.updateBranchRef(this.branch, newCommitSha);

        // Refresh state
        await this.refreshState();

        return newCommitSha;
    }

    /**
     * Public method to commit file changes
     * Used by sync service for pushing changes
     */
    async commitFileChanges(
        changes: FileChange[],
        filesToWrite: Map<string, { content: string; encoding: "base64" | "utf-8" }>,
        message: string
    ): Promise<string> {
        const writes: Array<{
            path: string;
            content: string;
            encoding: "base64" | "utf-8";
        }> = [];
        const deletes: string[] = [];

        for (const change of changes) {
            if (change.isDeleted()) {
                deletes.push(change.path);
            } else {
                const fileData = filesToWrite.get(change.path);
                if (fileData) {
                    writes.push({
                        path: change.path,
                        content: fileData.content,
                        encoding: fileData.encoding,
                    });
                }
            }
        }

        return this.commitChanges(writes, deletes, message);
    }
}
