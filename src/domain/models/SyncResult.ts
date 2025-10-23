/**
 * Domain model representing the result of a synchronization operation
 */

export type SyncOperationType = "push" | "pull" | "bidirectional";

export interface FileOperation {
    path: string;
    operation: "created" | "modified" | "deleted" | "conflict_resolved";
    success: boolean;
    error?: string;
}

export interface ISyncResult {
    success: boolean;
    operationType: SyncOperationType;
    fileOperations: FileOperation[];
    conflictsResolved: number;
    errors: string[];
    startTime: Date;
    endTime: Date;
}

export class SyncResult implements ISyncResult {
    success: boolean;
    operationType: SyncOperationType;
    fileOperations: FileOperation[];
    conflictsResolved: number;
    errors: string[];
    startTime: Date;
    endTime: Date;

    constructor(data: Partial<ISyncResult> & { operationType: SyncOperationType }) {
        this.success = data.success ?? true;
        this.operationType = data.operationType;
        this.fileOperations = data.fileOperations ?? [];
        this.conflictsResolved = data.conflictsResolved ?? 0;
        this.errors = data.errors ?? [];
        this.startTime = data.startTime ?? new Date();
        this.endTime = data.endTime ?? new Date();
    }

    addFileOperation(operation: FileOperation): void {
        this.fileOperations.push(operation);
        if (!operation.success) {
            this.success = false;
            if (operation.error) {
                this.errors.push(operation.error);
            }
        }
    }

    getDurationMs(): number {
        return this.endTime.getTime() - this.startTime.getTime();
    }

    getSuccessfulOperations(): FileOperation[] {
        return this.fileOperations.filter(op => op.success);
    }

    getFailedOperations(): FileOperation[] {
        return this.fileOperations.filter(op => !op.success);
    }
}
