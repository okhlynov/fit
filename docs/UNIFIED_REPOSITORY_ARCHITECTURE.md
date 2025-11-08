# Unified Repository Architecture

## Overview

The FIT project has been refactored to use a **unified repository interface** (`IRepository`) that abstracts both local and git-based repositories behind a common API.

## Core Concept

**Before**: Separate interfaces for local and git operations
```typescript
ILocalRepository  - readFile(), writeFile(), deleteFile()
IGitRepository    - createBlob(), createTree(), createCommit(), updateBranchRef()
```

**After**: Single unified interface for all repositories
```typescript
IRepository - readFile(), writeFile(), listFiles(), computeAllFileHashes(), batchUpdate()
```

## Key Insight

Git-specific concepts (blobs, trees, commits, refs) are **implementation details** of how Git stores files. At a higher level, all repositories just:
- Read files
- Write files
- List files
- Compute file hashes
- Detect changes

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  IRepository (Unified Interface)                        │
│  - readFile()                                           │
│  - writeFile()                                          │
│  - listFiles()                                          │
│  - computeAllFileHashes()                               │
│  - batchUpdate()                                        │
│  - detectChanges()                                      │
│  - getState()                                           │
│  - commit()                                             │
└─────────────────────────────────────────────────────────┘
                         ↑
                         │ implements
         ┌───────────────┴───────────────┐
         │                               │
┌────────┴─────────┐          ┌─────────┴──────────┐
│ Local Adapter    │          │ Git Adapter        │
│                  │          │                    │
│ Wraps:           │          │ Wraps:             │
│ ILocalRepository │          │ IGitRepository     │
│                  │          │                    │
│ Maps directly    │          │ Hides:             │
│ to filesystem    │          │ - createBlob()     │
│                  │          │ - createTree()     │
│                  │          │ - createCommit()   │
│                  │          │ - updateBranchRef()│
└──────────────────┘          └────────────────────┘
```

## Benefits

### 1. Syncing Between Any Repository Types

You can now sync:
- **Local ↔ Git** (current use case)
- **Git ↔ Git** (GitHub to GitLab)
- **Local ↔ Local** (Obsidian to VS Code)

```typescript
const source: IRepository = RepositoryFactory.create({
    type: "git",
    gitProvider: "github",
    owner: "user",
    repository: "repo1",
    branch: "main",
    credentials: { type: "token", token: "..." }
});

const target: IRepository = RepositoryFactory.create({
    type: "git",
    gitProvider: "gitlab",
    owner: "user",
    repository: "repo2",
    branch: "main",
    credentials: { type: "token", token: "..." }
});

// Sync between two git repos!
const syncService = new SyncService(source, target);
await syncService.sync();
```

### 2. Simplified SyncService

SyncService no longer needs to know about git-specific operations:

```typescript
// Before
class SyncService {
    constructor(
        private localRepo: ILocalRepository,
        private gitRepo: IGitRepository
    ) {}

    async push() {
        // Complex git operations
        const blob = await this.gitRepo.createBlob(...);
        const tree = await this.gitRepo.createTree(...);
        const commit = await this.gitRepo.createCommit(...);
        await this.gitRepo.updateBranchRef(...);
    }
}

// After
class SyncService {
    constructor(
        private source: IRepository,
        private target: IRepository
    ) {}

    async push() {
        // Simple high-level operations
        await this.target.batchUpdate(files, deletes);
        await this.target.commit(message);
    }
}
```

### 3. Clearer Separation of Concerns

| Layer | Responsibility |
|-------|----------------|
| **Domain** | `IRepository` interface - what operations are needed |
| **Infrastructure** | Adapters - how to implement for different backends |
| **Application** | SyncService - orchestration of sync logic |

### 4. Git Implementation Details Hidden

Git-specific operations are now **internal implementation details** of `GitRepositoryAdapter`:

```typescript
// Public API (what SyncService sees)
await repository.batchUpdate(files, deletes);

// Internal implementation (hidden in GitRepositoryAdapter)
private async commitChanges() {
    const blobSha = await this.gitRepo.createBlob(...);
    const treeSha = await this.gitRepo.createTree(...);
    const commitSha = await this.gitRepo.createCommit(...);
    await this.gitRepo.updateBranchRef(...);
}
```

## Migration Path

The old interfaces (`IGitRepository`, `ILocalRepository`) still exist for **backward compatibility**.

### Current Code (no changes needed)
```typescript
const gitRepo = GitProviderFactory.create(...);
const localRepo = new ObsidianVaultRepository(...);
const syncService = new SyncService(localRepo, gitRepo, ...);
```

### New Code (using unified interface)
```typescript
const source = RepositoryFactory.create({ type: "local", ... }, vault);
const target = RepositoryFactory.create({ type: "git", ... });
const syncService = new SyncService(source, target);
```

## Usage Examples

### Example 1: Local to Git (current use case)

```typescript
import { RepositoryFactory } from "./infrastructure/RepositoryFactory";
import { ObsidianVaultRepository } from "./infrastructure/local/ObsidianVaultRepository";

const vaultRepo = new ObsidianVaultRepository(vault);

const localRepo = RepositoryFactory.createLocal(
    vaultRepo,
    "My Vault",
    "/path/to/vault"
);

const gitRepo = RepositoryFactory.create({
    type: "git",
    gitProvider: "github",
    owner: "myuser",
    repository: "mynotes",
    branch: "main",
    credentials: { type: "token", token: "ghp_..." }
}, "MyDevice");

// Sync
const source = localRepo;
const target = gitRepo;

// Get states
const sourceState = await source.getState();
const targetState = await target.getState();

// Detect changes
const changes = source.detectChanges(sourceState.fileHashes, targetState.fileHashes);

// Push changes
const filesToWrite = await Promise.all(
    changes.map(async (change) => {
        const file = await source.readFile(change.path);
        return {
            path: file.path,
            content: file.content,
            encoding: file.encoding
        };
    })
);

await target.batchUpdate(filesToWrite, []);
await target.commit("Sync from local");
```

### Example 2: GitHub to GitLab

```typescript
const githubRepo = RepositoryFactory.create({
    type: "git",
    gitProvider: "github",
    owner: "user",
    repository: "repo",
    branch: "main",
    credentials: { type: "token", token: "ghp_..." }
});

const gitlabRepo = RepositoryFactory.create({
    type: "git",
    gitProvider: "gitlab", // Future implementation
    owner: "user",
    repository: "repo",
    branch: "main",
    credentials: { type: "token", token: "glpat_..." }
});

// Mirror GitHub to GitLab
const githubState = await githubRepo.getState();
const gitlabState = await gitlabRepo.getState();

const changes = githubRepo.detectChanges(githubState.fileHashes, gitlabState.fileHashes);

// Copy all changed files
for (const change of changes) {
    if (!change.isDeleted()) {
        const file = await githubRepo.readFile(change.path);
        await gitlabRepo.writeFile(file.path, file.content, file.encoding);
    }
}

await gitlabRepo.commit("Mirror from GitHub");
```

### Example 3: Repository Information

```typescript
const repo = RepositoryFactory.create({ ... });

const info = await repo.getInfo();
console.log(`Type: ${info.type}`);        // "local" or "git"
console.log(`Name: ${info.name}`);        // "MyVault" or "user/repo"
console.log(`Location: ${info.location}`); // Path or URL
```

## Interface Reference

### IRepository

```typescript
interface IRepository {
    // Metadata
    getInfo(): Promise<RepositoryInfo>;

    // File operations
    readFile(path: string): Promise<RepositoryFile>;
    writeFile(path: string, content: string, encoding): Promise<FileOperationResult>;
    deleteFile(path: string): Promise<FileOperationResult>;
    fileExists(path: string): Promise<boolean>;

    // Listing
    listFiles(excludePatterns?: string[]): Promise<string[]>;

    // Hashing
    computeFileHash(path: string): Promise<string>;
    computeAllFileHashes(excludePatterns?: string[]): Promise<Record<string, string>>;

    // Batch operations
    batchUpdate(filesToWrite, filesToDelete): Promise<FileOperationResult[]>;

    // Change detection
    detectChanges(current, previous): FileChange[];

    // State management
    getState(excludePatterns?: string[]): Promise<RepositoryState>;

    // Versioning
    commit(message: string): Promise<string>; // Returns version/commit SHA

    // Utilities
    createBackup(path: string, backupDir: string): Promise<void>;
    ensureDirectoryExists(path: string): Promise<void>;
}
```

### RepositoryConfig

```typescript
interface RepositoryConfig {
    type: "local" | "git";

    // Local config
    localPath?: string;

    // Git config
    gitProvider?: "github" | "gitlab" | "bitbucket" | "gitea";
    owner?: string;
    repository?: string;
    branch?: string;
    credentials?: GitCredentials;
}
```

## Implementation Details

### LocalRepositoryAdapter

**Simple**: Most operations map directly to `ILocalRepository` methods.

```typescript
async readFile(path: string): Promise<RepositoryFile> {
    const localFile = await this.localRepo.readFile(path);
    return this.mapToRepositoryFile(localFile);
}
```

### GitRepositoryAdapter

**Complex**: Hides git-specific operations.

Key methods:
- `readFile()` - Fetches blob using SHA from tree
- `writeFile()` - Validates blob creation (actual write deferred to commit)
- `batchUpdate()` - Creates blobs, tree, commit, and updates ref
- `getState()` - Returns current branch commit SHA and file hashes

### RepositoryFactory

Factory for creating repositories:

```typescript
// From config
const repo = RepositoryFactory.create(config, deviceName);

// Direct construction
const localRepo = RepositoryFactory.createLocal(vaultRepo, name, location);
const gitRepo = RepositoryFactory.createGit(githubRepo, branch, name, device);
```

## Design Principles

1. **Abstraction**: Git blobs/trees/commits are hidden from application layer
2. **Composition**: Adapters wrap existing implementations
3. **Flexibility**: Can sync between any repository types
4. **Backward Compatible**: Old interfaces still work
5. **Interface Segregation**: Single, focused interface for all repos

## Future Enhancements

1. **Add GitLab/Bitbucket providers** - Just implement `IGitRepository`
2. **Add VS Code workspace support** - Implement `ILocalRepository`
3. **Bi-directional git sync** - Sync GitHub ↔ GitLab
4. **Backup strategies** - Multiple repository targets
5. **Conflict resolution** - Works across any repository pair

## Conclusion

The unified repository architecture:
- ✅ Simplifies sync logic
- ✅ Hides git implementation details
- ✅ Enables new use cases (git-to-git sync)
- ✅ Maintains backward compatibility
- ✅ Follows SOLID principles

The project is now about **"syncing files between repositories"** rather than **"syncing between local files and git"**.
