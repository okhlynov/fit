/**
 * Domain model representing the current synchronization state
 */

import { FileChange } from "./FileChange";

export type SyncStatus =
    | "in_sync"
    | "local_ahead"
    | "remote_ahead"
    | "diverged_compatible"
    | "diverged_conflicted";

export interface FileConflict {
    path: string;
    localChange: FileChange;
    remoteChange: FileChange;
}

export interface ISyncState {
    status: SyncStatus;
    localChanges: FileChange[];
    remoteChanges: FileChange[];
    conflicts: FileConflict[];
    localCommitSha?: string;
    remoteCommitSha?: string;
}

export class SyncState implements ISyncState {
    status: SyncStatus;
    localChanges: FileChange[];
    remoteChanges: FileChange[];
    conflicts: FileConflict[];
    localCommitSha?: string;
    remoteCommitSha?: string;

    constructor(data: ISyncState) {
        this.status = data.status;
        this.localChanges = data.localChanges;
        this.remoteChanges = data.remoteChanges;
        this.conflicts = data.conflicts;
        this.localCommitSha = data.localCommitSha;
        this.remoteCommitSha = data.remoteCommitSha;
    }

    hasLocalChanges(): boolean {
        return this.localChanges.length > 0;
    }

    hasRemoteChanges(): boolean {
        return this.remoteChanges.length > 0;
    }

    hasConflicts(): boolean {
        return this.conflicts.length > 0;
    }

    isInSync(): boolean {
        return this.status === "in_sync";
    }

    requiresPush(): boolean {
        return this.status === "local_ahead" || this.status === "diverged_compatible" || this.status === "diverged_conflicted";
    }

    requiresPull(): boolean {
        return this.status === "remote_ahead" || this.status === "diverged_compatible" || this.status === "diverged_conflicted";
    }
}
