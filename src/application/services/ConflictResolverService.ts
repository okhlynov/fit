/**
 * Conflict Resolver Service
 * Handles conflict detection and resolution when local and remote changes clash
 */

import { FileChange } from "../../domain/models/FileChange";
import { SyncState, FileConflict } from "../../domain/models/SyncState";
import { ILocalRepository } from "../../domain/repositories/ILocalRepository";
import { IGitRepository } from "../../domain/repositories/IGitRepository";
import {
    extractExtension,
    RECOGNIZED_BINARY_EXT,
    removeLineEndingsFromBase64String,
} from "../../shared/utils";

export type ConflictResolutionStrategy = "binary" | "utf-8";

export interface ConflictReport {
    path: string;
    strategy: ConflictResolutionStrategy;
    localContent: string;
    remoteContent: string;
    areSame: boolean;
}

export interface ConflictResolutionResult {
    path: string;
    resolved: boolean;
    backupCreated: boolean;
    error?: string;
}

export class ConflictResolverService {
    private localRepo: ILocalRepository;
    private gitRepo: IGitRepository;
    private conflictBackupDir: string;

    constructor(
        localRepo: ILocalRepository,
        gitRepo: IGitRepository,
        conflictBackupDir: string = "_fit"
    ) {
        this.localRepo = localRepo;
        this.gitRepo = gitRepo;
        this.conflictBackupDir = conflictBackupDir;
    }

    /**
     * Detect conflicts between local and remote changes
     */
    detectConflicts(
        localChanges: FileChange[],
        remoteChanges: FileChange[]
    ): FileConflict[] {
        const conflicts: FileConflict[] = [];
        const remoteChangeMap = new Map(
            remoteChanges.map((change) => [change.path, change])
        );

        for (const localChange of localChanges) {
            const remoteChange = remoteChangeMap.get(localChange.path);
            if (remoteChange) {
                conflicts.push({
                    path: localChange.path,
                    localChange,
                    remoteChange,
                });
            }
        }

        return conflicts;
    }

    /**
     * Generate a conflict report for a specific file
     */
    async generateConflictReport(
        conflict: FileConflict,
        remoteFileSha: string
    ): Promise<ConflictReport> {
        const { path, localChange, remoteChange } = conflict;

        // Both deleted - no conflict
        if (localChange.isDeleted() && remoteChange.isDeleted()) {
            return {
                path,
                strategy: "utf-8",
                localContent: "",
                remoteContent: "",
                areSame: true,
            };
        }

        // Get local content
        let localContent = "";
        if (!localChange.isDeleted()) {
            const localFile = await this.localRepo.readFile(path);
            localContent = localFile.content;
        }

        // Get remote content
        let remoteContent = "";
        if (!remoteChange.isDeleted() && remoteFileSha) {
            const remoteBlob = await this.gitRepo.getBlob(remoteFileSha);
            remoteContent = remoteBlob.content;
        }

        // Determine strategy
        const extension = extractExtension(path);
        const strategy: ConflictResolutionStrategy =
            extension && RECOGNIZED_BINARY_EXT.includes(extension)
                ? "binary"
                : "utf-8";

        // Compare contents
        const areSame =
            removeLineEndingsFromBase64String(localContent) ===
            removeLineEndingsFromBase64String(remoteContent);

        return {
            path,
            strategy,
            localContent,
            remoteContent,
            areSame,
        };
    }

    /**
     * Resolve a single file conflict
     */
    async resolveConflict(
        conflict: FileConflict,
        remoteFileSha: string
    ): Promise<ConflictResolutionResult> {
        const report = await this.generateConflictReport(conflict, remoteFileSha);

        // If contents are the same, no real conflict
        if (report.areSame) {
            return {
                path: conflict.path,
                resolved: true,
                backupCreated: false,
            };
        }

        // If both deleted, also no conflict
        if (
            conflict.localChange.isDeleted() &&
            conflict.remoteChange.isDeleted()
        ) {
            return {
                path: conflict.path,
                resolved: true,
                backupCreated: false,
            };
        }

        // Store remote version in backup directory
        try {
            if (!conflict.remoteChange.isDeleted()) {
                await this.localRepo.writeFile(
                    `${this.conflictBackupDir}/${conflict.path}`,
                    report.remoteContent,
                    "base64"
                );
            }

            return {
                path: conflict.path,
                resolved: false,
                backupCreated: true,
            };
        } catch (error: any) {
            return {
                path: conflict.path,
                resolved: false,
                backupCreated: false,
                error: error.message,
            };
        }
    }

    /**
     * Resolve all conflicts
     */
    async resolveConflicts(
        conflicts: FileConflict[],
        remoteFileShas: Record<string, string>
    ): Promise<ConflictResolutionResult[]> {
        const results: ConflictResolutionResult[] = [];

        for (const conflict of conflicts) {
            const remoteFileSha = remoteFileShas[conflict.path];
            const result = await this.resolveConflict(conflict, remoteFileSha);
            results.push(result);
        }

        return results;
    }

    /**
     * Filter changes to exclude conflicts
     */
    filterNonConflictingChanges(
        changes: FileChange[],
        conflicts: FileConflict[]
    ): FileChange[] {
        const conflictPaths = new Set(conflicts.map((c) => c.path));
        return changes.filter((change) => !conflictPaths.has(change.path));
    }

    /**
     * Filter changes to exclude unresolved conflicts
     */
    filterNonConflictingChangesWithResolution(
        changes: FileChange[],
        conflicts: FileConflict[],
        resolutionResults: ConflictResolutionResult[]
    ): FileChange[] {
        const unresolvedPaths = new Set(
            resolutionResults
                .filter((r) => !r.resolved)
                .map((r) => r.path)
        );
        return changes.filter((change) => !unresolvedPaths.has(change.path));
    }
}
