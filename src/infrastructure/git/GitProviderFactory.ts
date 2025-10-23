/**
 * Git Provider Factory
 * Creates git repository instances based on provider type
 * Supports: GitHub (implemented), GitLab (future), Bitbucket (future), etc.
 */

import {
    IGitRepository,
    GitRepositoryConfig,
} from "../../domain/repositories/IGitRepository";
import { GitHubRepository } from "./providers/GitHubRepository";

export type GitProviderType = "github" | "gitlab" | "bitbucket" | "gitea";

export interface GitProviderFactoryConfig {
    providerType: GitProviderType;
    config: GitRepositoryConfig;
    deviceName?: string;
}

export class GitProviderFactory {
    /**
     * Create a git repository instance based on provider type
     */
    static create(factoryConfig: GitProviderFactoryConfig): IGitRepository {
        const { providerType, config, deviceName } = factoryConfig;

        switch (providerType) {
            case "github":
                return new GitHubRepository(config, deviceName || "Unknown Device");

            case "gitlab":
                throw new Error(
                    "GitLab provider not yet implemented. Coming soon!"
                );

            case "bitbucket":
                throw new Error(
                    "Bitbucket provider not yet implemented. Coming soon!"
                );

            case "gitea":
                throw new Error(
                    "Gitea provider not yet implemented. Coming soon!"
                );

            default:
                throw new Error(
                    `Unknown git provider type: ${providerType}. Supported providers: github, gitlab, bitbucket, gitea`
                );
        }
    }

    /**
     * Get list of supported git providers
     */
    static getSupportedProviders(): GitProviderType[] {
        return ["github", "gitlab", "bitbucket", "gitea"];
    }

    /**
     * Get list of implemented git providers
     */
    static getImplementedProviders(): GitProviderType[] {
        return ["github"];
    }

    /**
     * Check if a provider is supported
     */
    static isSupported(providerType: string): providerType is GitProviderType {
        return this.getSupportedProviders().includes(
            providerType as GitProviderType
        );
    }

    /**
     * Check if a provider is implemented
     */
    static isImplemented(providerType: GitProviderType): boolean {
        return this.getImplementedProviders().includes(providerType);
    }
}

/**
 * Example usage for adding a new provider:
 *
 * 1. Create a new file: src/infrastructure/git/providers/GitLabRepository.ts
 * 2. Implement the IGitRepository interface
 * 3. Add the provider to GitProviderFactory.create() switch statement
 * 4. Add to getImplementedProviders() list
 *
 * Example GitLab implementation skeleton:
 *
 * ```typescript
 * import { IGitRepository, GitRepositoryConfig } from "../../../domain/repositories/IGitRepository";
 *
 * export class GitLabRepository implements IGitRepository {
 *     constructor(config: GitRepositoryConfig, deviceName: string) {
 *         // Initialize GitLab API client
 *     }
 *
 *     async getUser() { ... }
 *     async listRepositories() { ... }
 *     async getBranchCommitSha() { ... }
 *     // ... implement all IGitRepository methods
 * }
 * ```
 */
