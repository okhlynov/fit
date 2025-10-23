/**
 * Local Repository Interface - Abstraction for local file system operations
 * This interface can be implemented by Obsidian Vault, VS Code workspace, plain file system, etc.
 */

import { FileChange } from "../models/FileChange";

export interface LocalFile {
    path: string;
    content: string;
    encoding: "base64" | "utf-8";
    sha: string;
    exists: boolean;
}

export interface LocalFileOperation {
    path: string;
    operation: "created" | "modified" | "deleted";
    success: boolean;
    error?: string;
}

/**
 * Core interface for local file system operations
 */
export interface ILocalRepository {
    /**
     * Read a file from the local file system
     */
    readFile(path: string): Promise<LocalFile>;

    /**
     * Write a file to the local file system
     */
    writeFile(path: string, content: string, encoding: "base64" | "utf-8"): Promise<LocalFileOperation>;

    /**
     * Delete a file from the local file system
     */
    deleteFile(path: string): Promise<LocalFileOperation>;

    /**
     * Check if a file exists
     */
    fileExists(path: string): Promise<boolean>;

    /**
     * List all files in the repository
     */
    listFiles(excludePatterns?: string[]): Promise<string[]>;

    /**
     * Compute SHA-1 hash for a file
     */
    computeFileSha(path: string): Promise<string>;

    /**
     * Compute SHA-1 hashes for all files
     */
    computeAllFileShas(excludePatterns?: string[]): Promise<Record<string, string>>;

    /**
     * Detect local changes by comparing current state with previous state
     */
    detectLocalChanges(
        currentState: Record<string, string>,
        previousState: Record<string, string>
    ): FileChange[];

    /**
     * Batch update multiple files
     */
    batchUpdate(
        filesToWrite: Array<{ path: string; content: string; encoding: "base64" | "utf-8" }>,
        filesToDelete: string[]
    ): Promise<LocalFileOperation[]>;

    /**
     * Create a backup copy of a file (for conflict resolution)
     */
    createBackup(path: string, backupDir: string): Promise<void>;

    /**
     * Ensure a directory exists
     */
    ensureDirectoryExists(path: string): Promise<void>;
}
