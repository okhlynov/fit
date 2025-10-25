/**
 * Domain layer exports
 */

// Models
export * from "./models/FileChange";
export * from "./models/SyncState";
export * from "./models/SyncResult";

// Repository interfaces
export * from "./repositories/IRepository"; // Unified interface
export * from "./repositories/IGitRepository"; // Git-specific (legacy)
export * from "./repositories/ILocalRepository"; // Local-specific (legacy)
