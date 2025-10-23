## FIT Plugin - Layered Architecture

This document describes the new layered architecture that supports multiple git providers.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│  Presentation Layer (main.ts, fitSetting.ts)                   │
│  - Plugin lifecycle management                                   │
│  - User interface and settings                                  │
│  - Notifications and user feedback                              │
└─────────────────────────────────────────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────────────┐
│  Application Layer (application/services/)                      │
│  - SyncService: Orchestrates sync operations                    │
│  - ConflictResolverService: Handles conflict detection/resolution│
└─────────────────────────────────────────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────────────┐
│  Domain Layer (domain/)                                          │
│  - Models: FileChange, SyncState, SyncResult                    │
│  - Repository Interfaces: IGitRepository, ILocalRepository      │
└─────────────────────────────────────────────────────────────────┘
                             ↓
┌─────────────────────────────────────────────────────────────────┐
│  Infrastructure Layer (infrastructure/)                          │
│  ┌────────────────────────────┐  ┌───────────────────────────┐ │
│  │ Git Providers              │  │ Local Repository          │ │
│  │ - GitHubRepository         │  │ - ObsidianVaultRepository │ │
│  │ - GitLabRepository (future)│  │                           │ │
│  │ - BitbucketRepo (future)   │  │                           │ │
│  └────────────────────────────┘  └───────────────────────────┘ │
│  GitProviderFactory                                             │
└─────────────────────────────────────────────────────────────────┘
```

## Layer Descriptions

### 1. Presentation Layer
- **Location:** `main.ts`, `fitSetting.ts`, `fitNotice.ts`
- **Responsibility:** User interface, plugin lifecycle, user notifications
- **Dependencies:** Application layer services

### 2. Application Layer
- **Location:** `src/application/services/`
- **Responsibility:** Business logic orchestration, use cases
- **Key Components:**
  - **SyncService**: Main sync orchestration logic
  - **ConflictResolverService**: Conflict detection and resolution

### 3. Domain Layer
- **Location:** `src/domain/`
- **Responsibility:** Core business models and repository interfaces
- **Key Components:**
  - **Models**: `FileChange`, `SyncState`, `SyncResult`
  - **Repository Interfaces**: `IGitRepository`, `ILocalRepository`

### 4. Infrastructure Layer
- **Location:** `src/infrastructure/`
- **Responsibility:** External service implementations
- **Key Components:**
  - **Git Providers**: GitHub, GitLab (future), Bitbucket (future)
  - **Local Repository**: Obsidian Vault implementation
  - **GitProviderFactory**: Creates appropriate git provider instance

## Key Design Patterns

### 1. Repository Pattern
Abstracts data access logic through interfaces:
- `IGitRepository`: Git operations (provider-agnostic)
- `ILocalRepository`: Local file operations (platform-agnostic)

### 2. Factory Pattern
`GitProviderFactory` creates the appropriate git provider based on configuration.

### 3. Dependency Injection
Services receive dependencies through constructor injection, making them testable and loosely coupled.

### 4. Strategy Pattern
Different sync strategies (push, pull, bidirectional, with conflicts) handled through the same interface.

## Adding a New Git Provider

To add support for a new git provider (e.g., GitLab):

1. **Create Provider Implementation**
   ```typescript
   // src/infrastructure/git/providers/GitLabRepository.ts
   import { IGitRepository } from "../../../domain/repositories/IGitRepository";

   export class GitLabRepository implements IGitRepository {
       // Implement all IGitRepository methods using GitLab API
   }
   ```

2. **Update Factory**
   ```typescript
   // src/infrastructure/git/GitProviderFactory.ts
   case "gitlab":
       return new GitLabRepository(config, deviceName);
   ```

3. **Update Settings UI**
   - Add provider selection dropdown
   - Provider-specific configuration fields

## Migration from Old Architecture

### Old Structure
```
fit.ts           → Mixed GitHub API + local operations + business logic
fitSync.ts       → Sync orchestration + conflict resolution
fitPush/Pull.ts  → Push/pull operations
vaultOps.ts      → Local file operations
```

### New Structure
```
infrastructure/
  git/providers/GitHubRepository.ts     → GitHub API only
  local/ObsidianVaultRepository.ts      → Local operations only

application/services/
  SyncService.ts                        → Sync orchestration
  ConflictResolverService.ts            → Conflict resolution

domain/
  models/                               → Domain models
  repositories/                         → Repository interfaces
```

## Benefits of New Architecture

1. **Multi-Provider Support**: Easy to add GitLab, Bitbucket, Gitea, etc.
2. **Separation of Concerns**: Each layer has single responsibility
3. **Testability**: Dependencies injected, easy to mock
4. **Maintainability**: Clear boundaries, easy to locate logic
5. **Extensibility**: New features don't require changes to core logic

## State Management

The `SyncService` maintains state through `SyncStateStore`:
```typescript
interface SyncStateStore {
    localSha: Record<string, string>;      // Current local file hashes
    remoteSha: Record<string, string>;     // Last known remote hashes
    remoteCommitSha: string | null;        // Last known remote commit
}
```

This state is persisted by the plugin and used to detect changes.

## Sync Flow

```
User triggers sync
    ↓
SyncService.sync()
    ↓
analyzeSyncState()
    ├─ Compute local file hashes
    ├─ Fetch remote state
    ├─ Detect local changes
    ├─ Detect remote changes
    └─ Detect conflicts
    ↓
Route to appropriate handler:
    ├─ in_sync → Do nothing
    ├─ local_ahead → push()
    ├─ remote_ahead → pull()
    ├─ diverged_compatible → bidirectionalSync()
    └─ diverged_conflicted → syncWithConflicts()
    ↓
Update state store
    ↓
Return SyncResult
```

## File Operations Decision Logic

### Push Operation
1. Analyze local changes vs stored state
2. For each changed file:
   - If deleted → Create tree node with null SHA
   - If created/modified → Read file, create blob, create tree node
3. Create git tree from nodes
4. Create commit with message
5. Update branch reference

### Pull Operation
1. Analyze remote changes vs stored state
2. For each changed file:
   - If deleted → Delete local file
   - If created/modified → Fetch blob, write to local
3. Batch update local files
4. Update state

### Conflict Resolution
1. Detect files changed both locally and remotely
2. For each conflict:
   - Compare local vs remote content
   - If same → Resolve automatically
   - If different → Store remote version in `_fit/` folder
3. Apply non-conflicting remote changes
4. Push all local changes (user resolves conflicts manually later)

## Testing Strategy

### Unit Tests
- Test each repository implementation independently
- Mock dependencies using interfaces
- Test domain models and their methods

### Integration Tests
- Test SyncService with mock repositories
- Test ConflictResolverService with test data
- Test GitProviderFactory provider selection

### E2E Tests
- Test full sync flow with real Obsidian vault
- Test with real GitHub repository (test account)

## Future Enhancements

1. **Additional Providers**
   - GitLab
   - Bitbucket
   - Gitea
   - Azure DevOps

2. **Advanced Features**
   - Selective sync (ignore patterns)
   - Merge strategies (theirs/ours/manual)
   - Sync history and rollback
   - Multi-branch support

3. **Performance**
   - Parallel file operations
   - Incremental syncing
   - Delta compression
