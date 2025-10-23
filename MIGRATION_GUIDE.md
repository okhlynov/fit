# Migration Guide: Refactored Architecture

This guide explains how to migrate from the old architecture to the new layered architecture that supports multiple git providers.

## Overview of Changes

### Old Architecture
- **fit.ts**: Monolithic class with GitHub API, local operations, and business logic
- **fitSync.ts**: Sync orchestration mixed with conflict resolution
- **fitPush/Pull.ts**: Push/pull operations tightly coupled to GitHub
- **vaultOps.ts**: Local file operations

### New Architecture
- **Domain Layer**: Clean models and repository interfaces
- **Application Layer**: Services for sync and conflict resolution
- **Infrastructure Layer**: Separate implementations for git providers and local storage
- **Presentation Layer**: Plugin adapter for easy integration

## Integration Steps

### Step 1: Update Plugin Settings

The `FitSettings` interface now includes `gitProvider`:

```typescript
export interface FitSettings {
    gitProvider: GitProviderType;  // NEW
    pat: string;
    owner: string;
    avatarUrl: string;
    repo: string;
    branch: string;
    deviceName: string;
    checkEveryXMinutes: number;
    autoSync: "on" | "off" | "muted" | "remind";
    notifyChanges: boolean;
    notifyConflicts: boolean;
}
```

### Step 2: Use FitPluginAdapter

Replace direct usage of `Fit` and `FitSync` with `FitPluginAdapter`:

```typescript
// Old way
import { Fit } from 'src/fit';
import { FitSync } from 'src/fitSync';

const fit = new Fit(settings, localStore, vaultOps);
const fitSync = new FitSync(fit, vaultOps, saveCallback);

// New way
import { FitPluginAdapter } from 'src/presentation/FitPluginAdapter';

const adapter = new FitPluginAdapter(
    this.app.vault,
    {
        gitProvider: settings.gitProvider,
        pat: settings.pat,
        owner: settings.owner,
        repo: settings.repo,
        branch: settings.branch,
        deviceName: settings.deviceName,
    },
    localStore
);

adapter.initialize();
```

### Step 3: Perform Sync

The sync operation is now simpler:

```typescript
// Old way
const result = await fitSync.sync(fitNotice);

// New way
const result = await adapter.sync({
    onMessage: (msg) => fitNotice.setMessage(msg)
});
```

### Step 4: Handle Sync Results

The new `SyncResult` model provides structured information:

```typescript
const result = await adapter.sync(progress);

if (result.success) {
    console.log(`Sync completed in ${result.getDurationMs()}ms`);
    console.log(`Files modified: ${result.getSuccessfulOperations().length}`);
    console.log(`Conflicts resolved: ${result.conflictsResolved}`);
} else {
    console.error('Sync failed:', result.errors);
    const failed = result.getFailedOperations();
    console.error('Failed operations:', failed);
}
```

### Step 5: Update State Storage

After sync, save the updated state:

```typescript
const result = await adapter.sync(progress);

// Get updated state
const newState = adapter.getStateStore();

// Save to plugin data
await this.saveData({
    settings: this.settings,
    localStore: newState
});
```

## Example: Complete Plugin Class

```typescript
import { Plugin } from 'obsidian';
import { FitPluginAdapter } from 'src/presentation/FitPluginAdapter';
import FitNotice from 'src/fitNotice';

export default class FitPlugin extends Plugin {
    settings: FitSettings;
    localStore: LocalStores;
    adapter: FitPluginAdapter;

    async onload() {
        await this.loadSettings();
        await this.loadLocalStore();

        // Initialize adapter
        this.adapter = new FitPluginAdapter(
            this.app.vault,
            {
                gitProvider: this.settings.gitProvider,
                pat: this.settings.pat,
                owner: this.settings.owner,
                repo: this.settings.repo,
                branch: this.settings.branch,
                deviceName: this.settings.deviceName,
            },
            this.localStore
        );

        if (this.adapter.isConfigured()) {
            this.adapter.initialize();
        }

        // Add ribbon icon
        this.addRibbonIcon('sync', 'Sync with Git', async () => {
            await this.sync();
        });

        // Add settings tab
        this.addSettingTab(new FitSettingTab(this.app, this));
    }

    async sync() {
        if (!this.adapter.isConfigured()) {
            new FitNotice(null, ['static'], 'Please configure settings first');
            return;
        }

        const notice = new FitNotice(null, ['sync']);

        try {
            const result = await this.adapter.sync({
                onMessage: (msg) => notice.setMessage(msg)
            });

            if (result.success) {
                notice.setMessage('Sync successful');

                // Save updated state
                await this.saveLocalStore(this.adapter.getStateStore());
            } else {
                notice.setMessage(`Sync failed: ${result.errors.join(', ')}`);
            }
        } catch (error) {
            notice.setMessage(`Sync error: ${error.message}`);
        }
    }

    async loadSettings() {
        const data = await this.loadData();
        this.settings = Object.assign({}, DEFAULT_SETTINGS, data?.settings);
    }

    async saveSettings() {
        await this.saveData({
            settings: this.settings,
            localStore: this.localStore
        });

        // Update adapter with new settings
        this.adapter.updateSettings({
            gitProvider: this.settings.gitProvider,
            pat: this.settings.pat,
            owner: this.settings.owner,
            repo: this.settings.repo,
            branch: this.settings.branch,
            deviceName: this.settings.deviceName,
        });
    }

    async loadLocalStore() {
        const data = await this.loadData();
        this.localStore = Object.assign({}, DEFAULT_LOCAL_STORE, data?.localStore);
    }

    async saveLocalStore(newState: PluginStateStore) {
        this.localStore = newState;
        await this.saveData({
            settings: this.settings,
            localStore: this.localStore
        });
    }
}
```

## Settings Tab Updates

Add git provider selection to your settings tab:

```typescript
import { GitProviderFactory } from 'src/infrastructure/git/GitProviderFactory';

new Setting(containerEl)
    .setName('Git Provider')
    .setDesc('Choose your git hosting provider')
    .addDropdown(dropdown => {
        // Add implemented providers
        const providers = GitProviderFactory.getImplementedProviders();
        providers.forEach(provider => {
            dropdown.addOption(provider, provider.toUpperCase());
        });

        // Add future providers (disabled)
        const allProviders = GitProviderFactory.getSupportedProviders();
        allProviders.forEach(provider => {
            if (!providers.includes(provider)) {
                dropdown.addOption(
                    provider,
                    `${provider.toUpperCase()} (coming soon)`,
                    true // disabled
                );
            }
        });

        dropdown
            .setValue(this.plugin.settings.gitProvider)
            .onChange(async (value) => {
                this.plugin.settings.gitProvider = value as GitProviderType;
                await this.plugin.saveSettings();
            });
    });
```

## Backward Compatibility

The old files (`fit.ts`, `fitSync.ts`, `fitPush.ts`, `fitPull.ts`) can remain in the codebase during migration. They can be removed once the new architecture is fully integrated and tested.

## Testing the Migration

1. **Load plugin with existing settings**
   - Ensure old settings are loaded correctly
   - Verify `gitProvider` defaults to "github"

2. **Perform a sync**
   - Test push-only scenario
   - Test pull-only scenario
   - Test bidirectional sync
   - Test conflict resolution

3. **Verify state persistence**
   - Check that `localStore` is updated after sync
   - Verify subsequent syncs use updated state

4. **Test settings updates**
   - Change git provider (when others are implemented)
   - Update credentials
   - Verify adapter is reinitialized

## Troubleshooting

### Issue: "Sync service not initialized"
**Solution**: Call `adapter.initialize()` after creating the adapter and before syncing.

### Issue: "GitLab provider not yet implemented"
**Solution**: Only GitHub is currently implemented. Other providers will be added in future releases.

### Issue: State not persisting
**Solution**: Ensure you call `saveLocalStore()` with the result of `adapter.getStateStore()` after each sync.

### Issue: Conflicts not resolving
**Solution**: Check the `_fit/` directory for conflicted files. These need to be manually resolved.

## Benefits of Migration

1. ✅ **Multi-provider support**: Easy to add GitLab, Bitbucket, etc.
2. ✅ **Better separation**: Clear boundaries between layers
3. ✅ **Easier testing**: Mockable interfaces
4. ✅ **Better error handling**: Structured error reporting
5. ✅ **Cleaner code**: Single responsibility per class

## Next Steps

After completing the migration:

1. Remove old files (`fit.ts`, `fitSync.ts`, `fitPush.ts`, `fitPull.ts`)
2. Update tests to use new architecture
3. Add support for additional git providers
4. Enhance error handling and user feedback
