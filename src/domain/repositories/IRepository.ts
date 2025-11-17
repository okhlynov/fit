/**
 * Unified Repository Interface
 *
 * High-level abstraction for any repository (local, git-based, etc.)
 * All repositories support: read, write, list, hash operations
 *
 * Git-specific concepts (blobs, commits, trees) are hidden as implementation details
 */

import { FileChange } from "../models/FileChange";
import { GitCredentials } from "./IGitRepository";

/**
 * Repository file representation
 */
export interface RepositoryFile {
    path: string;
    content: string;
    encoding: "base64" | "utf-8";
    hash: string;
    exists: boolean;
}

/**
 * Operation result for file operations
 */
export interface FileOperationResult {
    path: string;
    operation: "created" | "modified" | "deleted";
    success: boolean;
    error?: string;
}

/**
 * Repository metadata
 */
export interface RepositoryInfo {
    type: "local" | "git";
    name: string;
    location?: string; // Local path or remote URL
}

/**
 * Repository state snapshot
 */
export interface RepositoryState {
    fileHashes: Record<string, string>;
    version?: string; // Commit SHA for git repos, timestamp for local repos
}

/**
 * Core Repository Interface
 *
 * This interface represents any repository that can store and sync files.
 * Implementation details (like git blobs/commits) are hidden.
 */
export interface IRepository {
    /**
     * Get repository information
     */
    getInfo(): Promise<RepositoryInfo>;

    /**
     * Read a file from the repository
     */
    readFile(path: string): Promise<RepositoryFile>;

    /**
     * Write a file to the repository
     */
    writeFile(
        path: string,
        content: string,
        encoding: "base64" | "utf-8"
    ): Promise<FileOperationResult>;

    /**
     * Delete a file from the repository
     */
    deleteFile(path: string): Promise<FileOperationResult>;

    /**
     * Check if a file exists
     */
    fileExists(path: string): Promise<boolean>;

    /**
     * List all files in the repository
     */
    listFiles(excludePatterns?: string[]): Promise<string[]>;

    /**
     * Compute hash for a file
     */
    computeFileHash(path: string): Promise<string>;

    /**
     * Compute hashes for all files
     */
    computeAllFileHashes(
        excludePatterns?: string[]
    ): Promise<Record<string, string>>;

    /**
     * Batch update multiple files atomically
     */
    batchUpdate(
        filesToWrite: Array<{
            path: string;
            content: string;
            encoding: "base64" | "utf-8";
        }>,
        filesToDelete: string[]
    ): Promise<FileOperationResult[]>;

    /**
     * Detect changes between two states
     */
    detectChanges(
        currentState: Record<string, string>,
        previousState: Record<string, string>
    ): FileChange[];

    /**
     * Get current repository state
     */
    getState(excludePatterns?: string[]): Promise<RepositoryState>;

    /**
     * Commit changes (for repositories that support versioning)
     * Returns version identifier (commit SHA, timestamp, etc.)
     */
    commit(message: string): Promise<string>;

    /**
     * Create a backup of a file
     */
    createBackup(path: string, backupDir: string): Promise<void>;

    /**
     * Ensure directory exists for a file path
     */
    ensureDirectoryExists(path: string): Promise<void>;
}

/**
 * Configuration for repository connection
 */
export interface RepositoryConfig {
    type: "local" | "git";

    // For local repositories
    localPath?: string;

    // For git repositories
    gitProvider?: "github" | "gitlab" | "bitbucket" | "gitea";
    owner?: string;
    repository?: string;
    branch?: string;
    credentials?: GitCredentials;
}

// GitCredentials is imported from IGitRepository to avoid duplication
