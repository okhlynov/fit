/**
 * Domain model representing a file change in the system
 */

export type FileChangeStatus = "created" | "modified" | "deleted";
export type ChangeOrigin = "local" | "remote";

export interface IFileChange {
    path: string;
    status: FileChangeStatus;
    origin: ChangeOrigin;
    sha?: string;
    extension?: string;
}

export class FileChange implements IFileChange {
    path: string;
    status: FileChangeStatus;
    origin: ChangeOrigin;
    sha?: string;
    extension?: string;

    constructor(data: IFileChange) {
        this.path = data.path;
        this.status = data.status;
        this.origin = data.origin;
        this.sha = data.sha;
        this.extension = data.extension;
    }

    isLocal(): boolean {
        return this.origin === "local";
    }

    isRemote(): boolean {
        return this.origin === "remote";
    }

    isCreated(): boolean {
        return this.status === "created";
    }

    isModified(): boolean {
        return this.status === "modified";
    }

    isDeleted(): boolean {
        return this.status === "deleted";
    }

    conflictsWith(other: FileChange): boolean {
        return this.path === other.path && this.origin !== other.origin;
    }
}
