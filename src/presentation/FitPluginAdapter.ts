/**
 * FitPluginAdapter
 * Adapts the new layered architecture to work with the Obsidian plugin
 */

import { Vault } from "obsidian";
import { SyncService, SyncProgressCallback } from "../application/services/SyncService";
import { GitProviderFactory, GitProviderType } from "../infrastructure/git/GitProviderFactory";
import { ObsidianVaultRepository } from "../infrastructure/local/ObsidianVaultRepository";
import { GitRepositoryConfig } from "../domain/repositories/IGitRepository";
import { SyncResult } from "../domain/models/SyncResult";
import { GitUser, GitRepository } from "../domain/repositories/IGitRepository";

export interface PluginSettings {
    gitProvider: GitProviderType;
    pat: string;
    owner: string;
    repo: string;
    branch: string;
    deviceName: string;
}

export interface PluginStateStore {
    localSha: Record<string, string>;
    lastFetchedCommitSha: string | null;
    lastFetchedRemoteSha: Record<string, string>;
}

export class FitPluginAdapter {
    private syncService: SyncService | null = null;
    private vault: Vault;
    private settings: PluginSettings;
    private stateStore: PluginStateStore;

    constructor(
        vault: Vault,
        settings: PluginSettings,
        stateStore: PluginStateStore
    ) {
        this.vault = vault;
        this.settings = settings;
        this.stateStore = stateStore;
    }

    /**
     * Initialize the sync service with current settings
     */
    initialize(): void {
        // Create local repository
        const localRepo = new ObsidianVaultRepository(this.vault);

        // Create git repository config
        const gitConfig: GitRepositoryConfig = {
            owner: this.settings.owner,
            repository: this.settings.repo,
            branch: this.settings.branch,
            credentials: {
                type: "token",
                token: this.settings.pat,
            },
        };

        // Create git repository using factory
        const gitRepo = GitProviderFactory.create({
            providerType: this.settings.gitProvider,
            config: gitConfig,
            deviceName: this.settings.deviceName,
        });

        // Create sync service
        this.syncService = new SyncService(
            localRepo,
            gitRepo,
            this.settings.branch,
            this.settings.deviceName,
            {
                localSha: this.stateStore.localSha,
                remoteSha: this.stateStore.lastFetchedRemoteSha,
                remoteCommitSha: this.stateStore.lastFetchedCommitSha,
            }
        );
    }

    /**
     * Update settings
     */
    updateSettings(settings: PluginSettings): void {
        this.settings = settings;
        this.initialize(); // Reinitialize with new settings
    }

    /**
     * Perform synchronization
     */
    async sync(progress?: SyncProgressCallback): Promise<SyncResult> {
        if (!this.syncService) {
            throw new Error("Sync service not initialized. Call initialize() first.");
        }

        const result = await this.syncService.sync(progress);

        // Update state store after sync
        const newState = this.syncService.getStateStore();
        this.stateStore.localSha = newState.localSha;
        this.stateStore.lastFetchedRemoteSha = newState.remoteSha;
        this.stateStore.lastFetchedCommitSha = newState.remoteCommitSha;

        return result;
    }

    /**
     * Get current state store for persistence
     */
    getStateStore(): PluginStateStore {
        if (this.syncService) {
            const state = this.syncService.getStateStore();
            return {
                localSha: state.localSha,
                lastFetchedCommitSha: state.remoteCommitSha,
                lastFetchedRemoteSha: state.remoteSha,
            };
        }
        return this.stateStore;
    }

    /**
     * Get authenticated user info
     */
    async getUser(): Promise<GitUser> {
        const gitConfig: GitRepositoryConfig = {
            owner: this.settings.owner || "",
            repository: this.settings.repo || "",
            branch: this.settings.branch || "main",
            credentials: {
                type: "token",
                token: this.settings.pat,
            },
        };

        const gitRepo = GitProviderFactory.create({
            providerType: this.settings.gitProvider,
            config: gitConfig,
            deviceName: this.settings.deviceName,
        });

        return await gitRepo.getUser();
    }

    /**
     * List repositories
     */
    async listRepositories(): Promise<GitRepository[]> {
        const gitConfig: GitRepositoryConfig = {
            owner: this.settings.owner || "",
            repository: this.settings.repo || "",
            branch: this.settings.branch || "main",
            credentials: {
                type: "token",
                token: this.settings.pat,
            },
        };

        const gitRepo = GitProviderFactory.create({
            providerType: this.settings.gitProvider,
            config: gitConfig,
            deviceName: this.settings.deviceName,
        });

        return await gitRepo.listRepositories();
    }

    /**
     * Check if settings are configured
     */
    isConfigured(): boolean {
        return (
            this.settings.pat !== "" &&
            this.settings.owner !== "" &&
            this.settings.repo !== "" &&
            this.settings.branch !== ""
        );
    }
}
