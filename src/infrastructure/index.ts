/**
 * Infrastructure layer exports
 */

// Unified repository system
export * from "./RepositoryFactory";
export * from "./adapters/GitRepositoryAdapter";
export * from "./adapters/LocalRepositoryAdapter";

// Git providers (legacy/internal use)
export * from "./git/providers/GitHubRepository";
export * from "./git/GitProviderFactory";

// Local repository (legacy/internal use)
export * from "./local/ObsidianVaultRepository";
