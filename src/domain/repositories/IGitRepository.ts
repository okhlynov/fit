/**
 * Git Repository Interface - Abstraction for git provider operations
 * This interface can be implemented by GitHub, GitLab, Bitbucket, Gitea, etc.
 */

import { FileChange } from "../models/FileChange";

export interface GitUser {
    username: string;
    avatarUrl: string;
}

export interface GitRepository {
    name: string;
    owner: string;
}

export interface GitCommit {
    sha: string;
    message: string;
    author: string;
    date: Date;
}

export interface GitTreeNode {
    path: string;
    mode: "100644" | "100755" | "040000" | "160000" | "120000";
    type: "blob" | "tree" | "commit";
    sha: string | null;
}

export interface GitBlob {
    sha: string;
    content: string;
    encoding: "base64" | "utf-8";
}

export interface RemoteState {
    commitSha: string;
    treeSha: string;
    fileShas: Record<string, string>;
}

/**
 * Core interface that all git providers must implement
 */
export interface IGitRepository {
    /**
     * Get authenticated user information
     */
    getUser(): Promise<GitUser>;

    /**
     * List repositories accessible to the authenticated user
     */
    listRepositories(): Promise<GitRepository[]>;

    /**
     * Get current commit SHA for a branch
     */
    getBranchCommitSha(branch: string): Promise<string>;

    /**
     * Get tree SHA for a specific commit
     */
    getCommitTreeSha(commitSha: string): Promise<string>;

    /**
     * Get the full tree structure with file SHAs
     */
    getTreeWithShas(treeSha: string): Promise<Record<string, string>>;

    /**
     * Get tree nodes for building commits
     */
    getTreeNodes(treeSha: string): Promise<GitTreeNode[]>;

    /**
     * Get file content as blob
     */
    getBlob(sha: string): Promise<GitBlob>;

    /**
     * Create a blob from content
     */
    createBlob(content: string, encoding: "base64" | "utf-8"): Promise<string>;

    /**
     * Create a git tree from tree nodes
     */
    createTree(nodes: GitTreeNode[], baseTreeSha?: string): Promise<string>;

    /**
     * Create a commit
     */
    createCommit(treeSha: string, parentCommitSha: string, message: string): Promise<string>;

    /**
     * Update branch reference (push)
     */
    updateBranchRef(branch: string, commitSha: string): Promise<void>;

    /**
     * Get remote state (commit SHA, tree SHA, and file SHAs)
     */
    getRemoteState(branch: string): Promise<RemoteState>;

    /**
     * Detect changes between two states
     */
    detectRemoteChanges(
        currentState: Record<string, string>,
        previousState: Record<string, string>
    ): FileChange[];
}

/**
 * Configuration for git repository connection
 */
export interface GitRepositoryConfig {
    owner: string;
    repository: string;
    branch: string;
    credentials: GitCredentials;
}

/**
 * Credentials for git provider authentication
 */
export type GitCredentials =
    | { type: "token"; token: string }
    | { type: "oauth"; accessToken: string; refreshToken?: string }
    | { type: "ssh"; privateKey: string; publicKey: string };
