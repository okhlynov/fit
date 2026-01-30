# Fit sync provider decision note

## Current sync flow (Fit classes)

### What FitSync/FitPull/FitPush do today

* **Pre-sync analysis** (FitSync):
  * Computes local SHA map, compares with stored local state, and asks the provider if the remote commit SHA changed. When remote changes are detected, it pulls the full remote tree SHA map and diffs it against the stored remote SHA map. This produces `LocalChange`/`RemoteChange` sets and conflict detection. 【F:src/fitSync.ts†L33-L115】【F:src/fit.ts†L86-L194】
* **Pull path** (FitPull):
  * Loads the remote tree SHA map, diffs it, fetches blob content for changed files, and writes files locally. 【F:src/fitPull.ts†L24-L91】
* **Push path** (FitPush):
  * Builds tree nodes from local changes, creates blobs/trees/commit, updates the ref, and refreshes the remote tree SHA map. 【F:src/fitPush.ts†L19-L73】
* **Git provider operations** are implemented inside `Fit` using Octokit:
  * User/repo metadata: `getUser`, `getRepos`, `getBranches`. 【F:src/fit.ts†L124-L209】
  * Read state: `getRef`, `getCommitTreeSha`, `getTree`, `getRemoteTreeSha`, `getBlob`. 【F:src/fit.ts†L211-L355】【F:src/fit.ts†L387-L401】
  * Write state: `createBlob`, `createTree`, `createCommit`, `updateRef`, and local tree node construction. 【F:src/fit.ts†L295-L384】

### Provider capabilities required by current flow

From the above, the sync pipeline expects a git provider to supply:

1. **Remote state discovery**
   * Latest commit SHA for a branch (ref lookup).
   * Commit tree SHA and full tree listing with blob SHAs.
2. **Blob access**
   * Read blob content (base64/utf-8) by SHA.
3. **Write operations**
   * Create blobs from file content.
   * Create tree nodes with deletions.
   * Create a commit from a tree + parent commit.
   * Update branch refs.
4. **Repository metadata**
   * Authenticated user info, repo listing, branch listing.

## Mapping to IRepository / GitRepositoryAdapter

### What IRepository + GitRepositoryAdapter already provide

* **High-level repo operations** (`IRepository`): read/write files, list files, compute hashes, detect changes, get state, and batch updates. 【F:src/domain/repositories/IRepository.ts†L38-L138】
* **GitRepositoryAdapter** hides git details and exposes:
  * `getState()` -> remote commit + file SHA map via `IGitRepository.getRemoteState`. 【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L210-L237】【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L276-L284】
  * `readFile()` -> blob content by SHA. 【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L46-L78】
  * `batchUpdate()`/`commitFileChanges()` -> create blobs/trees/commits/ref updates. 【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L121-L190】【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L286-L365】
  * `detectChanges()` -> provider-driven diffing. 【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L200-L207】
* **RepositoryFactory** provides a single construction point for git and local repositories, using provider configuration from settings. 【F:src/infrastructure/RepositoryFactory.ts†L20-L78】

### Gaps vs current Fit flow

* Fit’s `remoteUpdated()` is a thin wrapper around “latest commit sha ≠ stored sha,” which maps to `IRepository.getState()` + version comparison. 【F:src/fit.ts†L102-L111】【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L210-L237】
* Fit’s “pull” uses `getRemoteTreeSha()` and per-file blobs; the adapter already surfaces the same data through `getState()`/`readFile()`. 【F:src/fitPull.ts†L24-L91】【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L46-L78】
* Fit’s “push” uses tree-node creation and commit updates; adapter does the same internally via `commitChanges()` or `commitFileChanges()`. 【F:src/fitPush.ts†L19-L73】【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L286-L365】

## Decision

**Keep the unified sync surface as `IRepository`, and retain `FitSync`/`FitPull`/`FitPush` as the GitHub-specific implementation (moved into infrastructure).**

Reasoning:
* The main application logic should only depend on the unified repository interface, while provider-specific behavior lives behind adapters. 【F:docs/UNIFIED_REPOSITORY_ARCHITECTURE.md†L1-L116】【F:src/domain/repositories/IRepository.ts†L38-L138】
* `FitSync`/`FitPull`/`FitPush` already encode GitHub/Octokit semantics; they can be treated as the GitHub `IGitRepository` backend (infrastructure layer) rather than the app-facing sync engine. 【F:src/fitSync.ts†L33-L115】【F:src/fitPull.ts†L24-L91】【F:src/fitPush.ts†L19-L73】

## Integration points in `main.ts`

When switching the main logic to `IRepository`, the integration points are:

1. **Repository creation**
   * Create the local repo via `RepositoryFactory.createLocal(...)` or `RepositoryFactory.create(...)` with a local repo instance (e.g., `ObsidianVaultRepository`).
   * Create the git repo via `RepositoryFactory.create(...)` using `gitProvider`, `owner`, `repository`, `branch`, `credentials` from `FitSettings`.
   * The plugin should avoid instantiating `Fit`/`FitSync` directly in `onload()`; instead it should create `IRepository` instances and pass them into the sync service. 【F:main.ts†L214-L224】
2. **Sync orchestration**
   * Use the application sync service that operates on `IRepository` instances for all sync flows.
   * The existing state store fields (`localSha`, `lastFetchedCommitSha`, `lastFetchedRemoteSha`) still map to `RepositoryState` + sync state tracking. 【F:src/domain/repositories/IRepository.ts†L69-L87】
3. **Error handling & notices**
   * `catchErrorAndNotify()` should no longer rely on `OctokitHttpError` in the main layer; translate provider errors surfaced through repository adapters into user-friendly notices. 【F:main.ts†L104-L147】

## Plan to adopt IRepository while keeping Fit* for GitHub

1. **Move Fit* classes into infrastructure**
   * Relocate `Fit`, `FitSync`, `FitPull`, `FitPush` into the infrastructure layer as the GitHub-specific implementation.
   * Wrap them behind `IGitRepository` or a GitHub-specific adapter that conforms to the new repository abstractions.
2. **Main logic uses IRepository only**
   * Update the sync service and plugin wiring to accept `IRepository` instances exclusively (local + git).
   * The GitHub path is then just one concrete provider behind `RepositoryFactory`/`GitRepositoryAdapter`.
3. **Bridge GitHub operations**
   * Map the existing Fit operations to the `IGitRepository` contract (remote state, blob reads, tree/commit updates) so `GitRepositoryAdapter` can remain the main entry point for sync. 【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L46-L190】【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L286-L365】
4. **Deprecation path**
   * Once the plugin no longer constructs `Fit` directly, treat the Fit classes as infrastructure-only and keep them for GitHub support.

## Can GitHubRepository replace FitSync/FitPull/FitPush?

**Short answer:** `GitHubRepository` can replace the *Git API access* portions of `Fit`/`FitPull`/`FitPush`, but it does **not** replace the sync orchestration or conflict handling logic that lives in `FitSync` and the application services.

* `GitHubRepository` implements `IGitRepository` (API operations: refs, trees, blobs, commits, remote state, diffing). It is already the canonical GitHub provider in the infrastructure layer. 【F:src/infrastructure/git/providers/GitHubRepository.ts†L1-L276】
* `FitSync`/`FitPull`/`FitPush` bundle **sync flow + conflict resolution orchestration** (pre-sync analysis, conflict detection, `_fit` conflict copies, multi-step push/pull) that is currently outside `IGitRepository`. Removing them without replacing that logic would drop functionality. 【F:src/fitSync.ts†L33-L269】【F:src/fitPull.ts†L24-L91】【F:src/fitPush.ts†L19-L73】

**Recommended path:**
* Keep `GitHubRepository` as the GitHub `IGitRepository` implementation.
* Migrate sync/conflict orchestration into the unified sync service that works on `IRepository` (or explicitly re-home the FitSync logic there).
* Only remove `FitSync`/`FitPull`/`FitPush` once the new `IRepository`-based sync layer provides equivalent conflict handling and bidirectional sync behavior.

## Refactor plan: separate Git integration from sync/conflict logic

Today, `FitSync`/`FitPull`/`FitPush` mix **Git provider calls** with **sync orchestration + conflict resolution**, which violates single-responsibility and makes reuse harder. The refactor goal is:

* **Infrastructure layer**: only provider adapters (`GitHubRepository`, `GitRepositoryAdapter`), exposing `IRepository`/`IGitRepository` operations.
* **Application layer**: sync orchestration + conflict resolution, expressed purely in `IRepository` terms.

### Extraction steps

1. **Extract conflict resolution into a dedicated application service**
   * Move `_fit` conflict handling, binary vs UTF-8 resolution, and conflict report generation out of `FitSync` into a `ConflictResolver` service that depends only on `IRepository` and local file operations **implemented via the local repository adapter** (e.g., `ILocalRepository` wrapped by `LocalRepositoryAdapter`). This keeps conflict handling within the repository abstraction rather than direct vault access. 【F:src/fitSync.ts†L69-L178】【F:src/domain/repositories/ILocalRepository.ts†L1-L38】【F:src/infrastructure/adapters/LocalRepositoryAdapter.ts†L1-L75】
2. **Extract pre-sync analysis into a sync planner**
   * Move `performPreSyncChecks()` and conflict detection into an application-level planner that compares `RepositoryState` and uses `IRepository.detectChanges()`; this replaces `FitSync`’s direct use of `Fit`/Octokit. 【F:src/fitSync.ts†L33-L115】【F:src/domain/repositories/IRepository.ts†L69-L118】
3. **Replace FitPull/FitPush with IRepository batch flows**
   * Pull: use `IRepository.readFile()` + local `batchUpdate()` (or local repository adapter) instead of `getRemoteTreeSha()`/`getBlob()`. 【F:src/fitPull.ts†L24-L91】【F:src/domain/repositories/IRepository.ts†L38-L118】
   * Push: use `IRepository.batchUpdate()` and `commit()` or `GitRepositoryAdapter.commitFileChanges()` to persist remote changes. 【F:src/fitPush.ts†L19-L73】【F:src/infrastructure/adapters/GitRepositoryAdapter.ts†L286-L365】
4. **Wire main plugin to IRepository-only services**
   * `main.ts` should construct repositories via `RepositoryFactory`, and sync exclusively via the new application services; Fit* stays infrastructure-only or is removed after parity. 【F:main.ts†L214-L224】【F:src/infrastructure/RepositoryFactory.ts†L20-L78】

### Outcome

* GitHub-specific logic lives in `GitHubRepository` (infrastructure).
* Sync and conflict handling are **reusable**, **testable**, and independent of provider-specific APIs.

## Consistency check / potential blockers

No hard blockers were identified, but there are **two alignment items** to resolve before implementation:

1. **Provider choice overlap**
   * The doc recommends keeping `GitHubRepository` as the canonical GitHub `IGitRepository` implementation, while earlier steps mention wrapping `Fit` behind `IGitRepository`.
   * **Resolution**: prefer `GitHubRepository` for GitHub API access; treat `Fit`/`FitPull`/`FitPush` as legacy and migrate their orchestration logic into the application layer. Only keep one GitHub `IGitRepository` implementation. 【F:src/infrastructure/git/providers/GitHubRepository.ts†L1-L276】
2. **Conflict handling destination**
   * Conflict handling currently writes directly to vault paths (via `FitSync`), but the plan calls for repository-bound operations.
   * **Resolution**: ensure the conflict resolver uses the local repository adapter (`ILocalRepository` via `LocalRepositoryAdapter`) so `_fit` writes remain within repository abstractions. 【F:src/fitSync.ts†L69-L178】【F:src/infrastructure/adapters/LocalRepositoryAdapter.ts†L1-L75】
