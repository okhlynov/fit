# Architecture

## Overview

FIT (File gIT sync) uses a layered architecture with clear separation of concerns, enabling multi-git-provider support and maintainability.

## Unified Repository Interface (New)

FIT now provides a **unified repository interface** (`IRepository`) that abstracts both local and git-based repositories behind a common API. This design treats the project as **"syncing between repositories"** rather than "syncing between local and git".

### Key Innovation

Git-specific concepts (blobs, trees, commits, refs) are **internal implementation details** hidden behind a high-level interface. All repositories, whether local or remote, support the same operations:

```typescript
interface IRepository {
    readFile(path: string): Promise<RepositoryFile>;
    writeFile(path: string, content: string, encoding): Promise<FileOperationResult>;
    listFiles(excludePatterns?: string[]): Promise<string[]>;
    computeAllFileHashes(excludePatterns?: string[]): Promise<Record<string, string>>;
    batchUpdate(filesToWrite, filesToDelete): Promise<FileOperationResult[]>;
    detectChanges(current, previous): FileChange[];
    getState(): Promise<RepositoryState>;
    commit(message: string): Promise<string>;
}
```

### Benefits

1. **Sync Any Repository Types**: Local ↔ Git, Git ↔ Git, Local ↔ Local
2. **Simplified Application Logic**: No need to handle git-specific operations in SyncService
3. **Clearer Abstraction**: Implementation details hidden from domain layer
4. **Backward Compatible**: Old interfaces (`IGitRepository`, `ILocalRepository`) still work

See [docs/UNIFIED_REPOSITORY_ARCHITECTURE.md](docs/UNIFIED_REPOSITORY_ARCHITECTURE.md) for complete details.

### Usage

```typescript
// Create repositories
const source = RepositoryFactory.create({ type: "local", ... });
const target = RepositoryFactory.create({ type: "git", gitProvider: "github", ... });

// Sync
const syncService = new SyncService(source, target);
await syncService.sync();
```

## Architectural Layers

```
┌─────────────────────────────────────────────────────────────────┐
│  Presentation Layer (main.ts, fitSetting.ts, fitNotice.ts)     │
│  - Plugin lifecycle management                                   │
│  - User interface and settings                                  │
│  - User notifications                                           │
└─────────────────────────────────────────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────────────┐
│  Application Layer (application/services/)                      │
│  - SyncService: Orchestrates sync operations                    │
│  - ConflictResolverService: Handles conflict resolution         │
└─────────────────────────────────────────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────────────┐
│  Domain Layer (domain/)                                          │
│  - Models: FileChange, SyncState, SyncResult                    │
│  - Repository Interfaces: IRepository (unified)                 │
│  - Legacy Interfaces: IGitRepository, ILocalRepository          │
└─────────────────────────────────────────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────────────┐
│  Infrastructure Layer (infrastructure/)                          │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │ RepositoryFactory (creates IRepository instances)          │ │
│  └────────────────────────────────────────────────────────────┘ │
│  ┌────────────────────────────┐  ┌───────────────────────────┐ │
│  │ Repository Adapters        │  │ Legacy Implementations    │ │
│  │ - GitRepositoryAdapter     │  │ - GitHubRepository        │ │
│  │ - LocalRepositoryAdapter   │  │ - ObsidianVaultRepository │ │
│  │   (wrap legacy interfaces) │  │ - GitProviderFactory      │ │
│  └────────────────────────────┘  └───────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

## Core Design Decisions

### 1. Repository Pattern

**Decision**: Separate data access logic behind interfaces.

**Rationale**:
- Abstracts git operations to support multiple providers
- Makes code testable by allowing mock implementations
- Separates business logic from infrastructure concerns

**Interfaces**:
- `IGitRepository`: Git provider operations (GitHub, GitLab, etc.)
- `ILocalRepository`: Local file system operations (Obsidian, VS Code, etc.)

### 2. Factory Pattern for Providers

**Decision**: Use `GitProviderFactory` to instantiate git providers.

**Rationale**:
- Single point for provider creation
- Easy to add new providers without modifying existing code
- Runtime provider selection based on user configuration

**Usage**:
```typescript
const gitRepo = GitProviderFactory.create({
    providerType: "github",  // or "gitlab", "bitbucket", etc.
    config: {
        owner: "username",
        repository: "repo-name",
        branch: "main",
        credentials: { type: "token", token: "..." }
    }
});
```

### 3. Layered Architecture

**Decision**: Strict layer separation with dependency flow: Presentation → Application → Domain ← Infrastructure

**Rationale**:
- **Domain Layer**: Contains no external dependencies, pure business logic
- **Application Layer**: Orchestrates domain objects, no UI or infrastructure knowledge
- **Infrastructure Layer**: Implements domain interfaces, contains all external dependencies
- **Presentation Layer**: Only layer that knows about Obsidian plugin API

**Dependency Rule**: Inner layers (Domain) never depend on outer layers (Infrastructure, Presentation).

### 4. Domain Models

**Decision**: Use rich domain models with behavior, not just data containers.

**Models**:
- `FileChange`: Represents a file change with helper methods (`isLocal()`, `isRemote()`, `conflictsWith()`)
- `SyncState`: Represents sync state with business logic (`requiresPush()`, `requiresPull()`, `hasConflicts()`)
- `SyncResult`: Operation result with analysis methods (`getSuccessfulOperations()`, `getDurationMs()`)

**Rationale**: Encapsulates business rules within domain objects.

### 5. State Management

**Decision**: Track three types of state to detect changes.

**State Types**:
```typescript
interface SyncStateStore {
    localSha: Record<string, string>;      // Current local file hashes
    remoteSha: Record<string, string>;     // Last known remote hashes
    remoteCommitSha: string | null;        // Last known commit SHA
}
```

**Rationale**: SHA-based change detection works across devices without file system watchers.

### 6. Conflict Resolution Strategy

**Decision**: On conflicts, backup remote version to `_fit/` directory and push local changes.

**Rationale**:
- Preserves both versions
- Allows user to manually resolve conflicts
- Never silently overwrite user's local work

**Flow**:
1. Detect files changed both locally and remotely
2. Compare contents
3. If different: Store remote version in `_fit/{original-path}`
4. Apply non-conflicting remote changes
5. Push all local changes (including conflicted files)

## Synchronization Decision Logic

### Sync State Determination

```
Analyze current state:
  ↓
  ├─ No local changes, no remote changes → IN_SYNC (do nothing)
  ├─ Local changes only → LOCAL_AHEAD (push)
  ├─ Remote changes only → REMOTE_AHEAD (pull)
  ├─ Both changed, no file overlap → DIVERGED_COMPATIBLE (bidirectional)
  └─ Both changed, same files → DIVERGED_CONFLICTED (resolve conflicts)
```

### Push Operation Decision

```
For each local change:
  ↓
  ├─ File deleted?
  │  ├─ Exists in remote? → Create tree node with sha: null (deletion marker)
  │  └─ Not in remote? → Skip (no-op)
  │
  └─ File created/modified?
     ├─ Read file from ILocalRepository
     ├─ Determine encoding (binary → base64, text → utf-8)
     ├─ Create blob via IGitRepository.createBlob()
     ├─ Compare with remote sha
     │  ├─ Same? → Skip (no-op)
     │  └─ Different? → Create tree node with new sha
     │
     └─ Collect all tree nodes → Create tree → Create commit → Update ref
```

### Pull Operation Decision

```
For each remote change:
  ↓
  ├─ File deleted?
  │  └─ Add to deletion list
  │
  └─ File created/modified?
     ├─ Fetch blob via IGitRepository.getBlob()
     ├─ Decode content (base64 or utf-8)
     └─ Add to write list

  ↓
Apply batch update via ILocalRepository.batchUpdate(writeList, deleteList)
```

### Conflict Resolution Decision

```
For each conflicted file:
  ↓
  ├─ Both deleted? → Resolve automatically (no-op)
  │
  ├─ Contents identical? → Resolve automatically (no-op)
  │
  └─ Contents differ?
     ├─ Determine file type (binary or text)
     ├─ Write remote version to _fit/{path}
     ├─ Filter remote change from pull list (keep local)
     └─ Include local change in push list
```

## Directory Structure

```
src/
├── domain/                           # Domain Layer
│   ├── models/                       # Domain models
│   │   ├── FileChange.ts
│   │   ├── SyncState.ts
│   │   └── SyncResult.ts
│   ├── repositories/                 # Repository interfaces
│   │   ├── IGitRepository.ts
│   │   └── ILocalRepository.ts
│   └── index.ts
│
├── application/                      # Application Layer
│   ├── services/
│   │   ├── SyncService.ts
│   │   └── ConflictResolverService.ts
│   └── index.ts
│
├── infrastructure/                   # Infrastructure Layer
│   ├── git/
│   │   ├── providers/
│   │   │   ├── GitHubRepository.ts
│   │   │   └── (future: GitLabRepository.ts)
│   │   └── GitProviderFactory.ts
│   ├── local/
│   │   └── ObsidianVaultRepository.ts
│   └── index.ts
│
├── presentation/                     # Presentation Layer
│   └── FitPluginAdapter.ts
│
└── shared/                           # Shared utilities
    └── utils.ts
```

## Adding New Git Providers

To add a new git provider (e.g., GitLab, Bitbucket, Gitea):

### 1. Implement Repository Interface

Create `src/infrastructure/git/providers/{Provider}Repository.ts`:

```typescript
import { IGitRepository, GitRepositoryConfig } from "../../../domain/repositories/IGitRepository";

export class GitLabRepository implements IGitRepository {
    constructor(config: GitRepositoryConfig, deviceName: string) {
        // Initialize GitLab API client
    }

    // Implement all IGitRepository methods
    async getUser() { /* ... */ }
    async getBranchCommitSha() { /* ... */ }
    async createCommit() { /* ... */ }
    // ... etc
}
```

### 2. Register in Factory

Update `src/infrastructure/git/GitProviderFactory.ts`:

```typescript
case "gitlab":
    return new GitLabRepository(config, deviceName);
```

### 3. Update Factory Methods

Add to `getImplementedProviders()`:

```typescript
static getImplementedProviders(): GitProviderType[] {
    return ["github", "gitlab"];
}
```

### 4. Update UI (Optional)

Add provider-specific settings if needed.

**That's it!** No changes required to domain or application layers.

## Design Patterns Summary

| Pattern | Location | Purpose |
|---------|----------|---------|
| Repository | `domain/repositories/` | Abstract data access |
| Factory | `infrastructure/git/GitProviderFactory.ts` | Provider instantiation |
| Adapter | `presentation/FitPluginAdapter.ts` | Bridge architecture to plugin |
| Dependency Injection | All services | Loose coupling |
| Strategy | `application/services/SyncService.ts` | Different sync strategies |

## Key Architectural Principles

1. **Separation of Concerns**: Each layer has a single, well-defined responsibility
2. **Dependency Inversion**: Depend on abstractions (interfaces), not implementations
3. **Open/Closed Principle**: Open for extension (new providers), closed for modification
4. **Interface Segregation**: Focused interfaces (`IGitRepository`, `ILocalRepository`)
5. **Single Responsibility**: Each class has one reason to change

## Benefits of This Architecture

1. **Multi-Provider Support**: Add new git providers easily
2. **Testability**: Mock interfaces for unit testing
3. **Maintainability**: Clear boundaries, easy to locate logic
4. **Extensibility**: Add features without modifying existing code
5. **Platform Independence**: Can support different local storage platforms
