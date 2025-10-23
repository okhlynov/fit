/**
 * GitHub implementation of IGitRepository
 * Uses Octokit (GitHub REST API client) to interact with GitHub
 */

import { Octokit } from "@octokit/core";
import {
    IGitRepository,
    GitUser,
    GitRepository,
    GitTreeNode,
    GitBlob,
    RemoteState,
    GitRepositoryConfig,
} from "../../../domain/repositories/IGitRepository";
import { FileChange } from "../../../domain/models/FileChange";
import { compareSha } from "../../../shared/utils";

export class GitHubRepositoryError extends Error {
    status: number;
    operation: string;

    constructor(message: string, status: number, operation: string) {
        super(message);
        this.name = "GitHubRepositoryError";
        this.status = status;
        this.operation = operation;
    }
}

export class GitHubRepository implements IGitRepository {
    private octokit: Octokit;
    private owner: string;
    private repository: string;
    private branch: string;
    private headers: Record<string, string>;
    private deviceName: string;

    constructor(config: GitRepositoryConfig, deviceName: string = "Unknown") {
        if (config.credentials.type !== "token") {
            throw new Error("GitHub repository only supports token authentication");
        }

        this.owner = config.owner;
        this.repository = config.repository;
        this.branch = config.branch;
        this.deviceName = deviceName;
        this.octokit = new Octokit({ auth: config.credentials.token });
        this.headers = {
            // Disable caching to avoid inconsistency for read after write
            // https://github.com/octokit/octokit.js/issues/890
            "If-None-Match": "",
            "X-GitHub-Api-Version": "2022-11-28",
        };
    }

    async getUser(): Promise<GitUser> {
        try {
            const { data: response } = await this.octokit.request(`GET /user`, {
                headers: this.headers,
            });
            return {
                username: response.login,
                avatarUrl: response.avatar_url,
            };
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "getUser"
            );
        }
    }

    async listRepositories(): Promise<GitRepository[]> {
        const allRepos: GitRepository[] = [];
        let page = 1;
        const perPage = 100;

        try {
            let hasMorePages = true;
            while (hasMorePages) {
                const { data: response } = await this.octokit.request(
                    `GET /user/repos`,
                    {
                        affiliation: "owner",
                        headers: this.headers,
                        per_page: perPage,
                        page: page,
                    }
                );
                allRepos.push(
                    ...response.map((r: any) => ({
                        name: r.name,
                        owner: r.owner.login,
                    }))
                );

                if (response.length < perPage) {
                    hasMorePages = false;
                }
                page++;
            }

            return allRepos;
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "listRepositories"
            );
        }
    }

    async listBranches(): Promise<string[]> {
        try {
            const { data: response } = await this.octokit.request(
                `GET /repos/{owner}/{repo}/branches`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    headers: this.headers,
                }
            );
            return response.map((r: any) => r.name);
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "listBranches"
            );
        }
    }

    async getBranchCommitSha(branch: string): Promise<string> {
        try {
            const { data: response } = await this.octokit.request(
                `GET /repos/{owner}/{repo}/git/ref/{ref}`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    ref: `heads/${branch}`,
                    headers: this.headers,
                }
            );
            return response.object.sha;
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "getBranchCommitSha"
            );
        }
    }

    async getCommitTreeSha(commitSha: string): Promise<string> {
        try {
            const { data: commit } = await this.octokit.request(
                `GET /repos/{owner}/{repo}/commits/{ref}`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    ref: commitSha,
                    headers: this.headers,
                }
            );
            return commit.commit.tree.sha;
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "getCommitTreeSha"
            );
        }
    }

    async getTreeWithShas(treeSha: string): Promise<Record<string, string>> {
        const treeNodes = await this.getTreeNodes(treeSha);
        const fileShas: Record<string, string> = {};

        for (const node of treeNodes) {
            // Only include blobs (files), not trees (directories)
            if (node.type === "blob" && node.sha) {
                // Ignore files in _fit/ directory (conflict resolution backups)
                if (!node.path.startsWith("_fit/")) {
                    fileShas[node.path] = node.sha;
                }
            }
        }

        return fileShas;
    }

    async getTreeNodes(treeSha: string): Promise<GitTreeNode[]> {
        try {
            const { data: tree } = await this.octokit.request(
                `GET /repos/{owner}/{repo}/git/trees/{tree_sha}`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    tree_sha: treeSha,
                    recursive: "true",
                    headers: this.headers,
                }
            );
            return tree.tree as GitTreeNode[];
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "getTreeNodes"
            );
        }
    }

    async getBlob(sha: string): Promise<GitBlob> {
        try {
            const { data: blob } = await this.octokit.request(
                `GET /repos/{owner}/{repo}/git/blobs/{file_sha}`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    file_sha: sha,
                    headers: this.headers,
                }
            );
            return {
                sha: blob.sha,
                content: blob.content,
                encoding: blob.encoding as "base64" | "utf-8",
            };
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "getBlob"
            );
        }
    }

    async createBlob(
        content: string,
        encoding: "base64" | "utf-8"
    ): Promise<string> {
        try {
            const { data: blob } = await this.octokit.request(
                `POST /repos/{owner}/{repo}/git/blobs`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    content,
                    encoding,
                    headers: this.headers,
                }
            );
            return blob.sha;
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "createBlob"
            );
        }
    }

    async createTree(
        nodes: GitTreeNode[],
        baseTreeSha?: string
    ): Promise<string> {
        try {
            const { data: newTree } = await this.octokit.request(
                `POST /repos/{owner}/{repo}/git/trees`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    tree: nodes,
                    base_tree: baseTreeSha,
                    headers: this.headers,
                }
            );
            return newTree.sha;
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "createTree"
            );
        }
    }

    async createCommit(
        treeSha: string,
        parentCommitSha: string,
        message?: string
    ): Promise<string> {
        const commitMessage =
            message ||
            `Commit from ${this.deviceName} on ${new Date().toLocaleString()}`;

        try {
            const { data: createdCommit } = await this.octokit.request(
                `POST /repos/{owner}/{repo}/git/commits`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    message: commitMessage,
                    tree: treeSha,
                    parents: [parentCommitSha],
                    headers: this.headers,
                }
            );
            return createdCommit.sha;
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "createCommit"
            );
        }
    }

    async updateBranchRef(branch: string, commitSha: string): Promise<void> {
        try {
            await this.octokit.request(
                `PATCH /repos/{owner}/{repo}/git/refs/{ref}`,
                {
                    owner: this.owner,
                    repo: this.repository,
                    ref: `heads/${branch}`,
                    sha: commitSha,
                    headers: this.headers,
                }
            );
        } catch (error: any) {
            throw new GitHubRepositoryError(
                error.message,
                error.status,
                "updateBranchRef"
            );
        }
    }

    async getRemoteState(branch: string): Promise<RemoteState> {
        const commitSha = await this.getBranchCommitSha(branch);
        const treeSha = await this.getCommitTreeSha(commitSha);
        const fileShas = await this.getTreeWithShas(treeSha);

        return {
            commitSha,
            treeSha,
            fileShas,
        };
    }

    detectRemoteChanges(
        currentState: Record<string, string>,
        previousState: Record<string, string>
    ): FileChange[] {
        const changes = compareSha(currentState, previousState, "remote");

        return changes.map(
            (change) =>
                new FileChange({
                    path: change.path,
                    status: this.mapRemoteStatus(change.status),
                    origin: "remote",
                    sha: change.currentSha,
                    extension: change.extension,
                })
        );
    }

    private mapRemoteStatus(
        status: "ADDED" | "MODIFIED" | "REMOVED"
    ): "created" | "modified" | "deleted" {
        switch (status) {
            case "ADDED":
                return "created";
            case "MODIFIED":
                return "modified";
            case "REMOVED":
                return "deleted";
        }
    }
}
