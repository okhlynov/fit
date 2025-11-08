/**
 * Repository Factory
 *
 * Creates IRepository instances for both local and git-based repositories.
 * Handles the complexity of instantiating the right implementation.
 */

import {
    IRepository,
    RepositoryConfig,
} from "../domain/repositories/IRepository";
import { ILocalRepository } from "../domain/repositories/ILocalRepository";
import { IGitRepository } from "../domain/repositories/IGitRepository";
import { GitRepositoryAdapter } from "./adapters/GitRepositoryAdapter";
import { LocalRepositoryAdapter } from "./adapters/LocalRepositoryAdapter";
import { GitProviderFactory } from "./git/GitProviderFactory";

export class RepositoryFactory {
    /**
     * Create a repository from configuration
     */
    static create(
        config: RepositoryConfig,
        deviceName: string = "Unknown",
        localRepoInstance?: ILocalRepository
    ): IRepository {
        if (config.type === "local") {
            if (!localRepoInstance) {
                throw new Error(
                    "Local repository instance is required for type 'local'"
                );
            }
            return new LocalRepositoryAdapter(
                localRepoInstance,
                config.localPath || "Local Repository",
                config.localPath || ""
            );
        }

        if (config.type === "git") {
            if (!config.gitProvider) {
                throw new Error("Git provider is required for type 'git'");
            }
            if (!config.owner || !config.repository || !config.branch) {
                throw new Error(
                    "Owner, repository, and branch are required for git repositories"
                );
            }
            if (!config.credentials) {
                throw new Error("Credentials are required for git repositories");
            }

            // Create git repository using existing factory
            const gitRepo = GitProviderFactory.create({
                providerType: config.gitProvider,
                config: {
                    owner: config.owner,
                    repository: config.repository,
                    branch: config.branch,
                    credentials: config.credentials,
                },
                deviceName,
            });

            // Wrap in adapter
            return new GitRepositoryAdapter(
                gitRepo,
                config.branch,
                `${config.owner}/${config.repository}`,
                deviceName
            );
        }

        throw new Error(`Unknown repository type: ${config.type}`);
    }

    /**
     * Create a local repository
     */
    static createLocal(
        localRepoInstance: ILocalRepository,
        name: string,
        location: string
    ): IRepository {
        return new LocalRepositoryAdapter(localRepoInstance, name, location);
    }

    /**
     * Create a git repository
     */
    static createGit(
        gitRepoInstance: IGitRepository,
        branch: string,
        repositoryName: string,
        deviceName: string = "Unknown"
    ): IRepository {
        return new GitRepositoryAdapter(
            gitRepoInstance,
            branch,
            repositoryName,
            deviceName
        );
    }

    /**
     * Get supported repository types
     */
    static getSupportedTypes(): Array<"local" | "git"> {
        return ["local", "git"];
    }

    /**
     * Get supported git providers
     */
    static getSupportedGitProviders(): string[] {
        return GitProviderFactory.getImplementedProviders();
    }
}
