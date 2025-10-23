# Migration from Old Architecture

> **Note**: This document is for migration purposes only. Once migration is complete, this file can be removed.
> For current architecture decisions, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Overview

This guide explains how to migrate from the old monolithic architecture to the new layered architecture.

## What Changed

### Old Architecture (Before Refactoring)
- **fit.ts**: Monolithic class (404 lines) - GitHub API + local operations + business logic
- **fitSync.ts**: Mixed sync orchestration + conflict resolution (357 lines)
- **fitPush/Pull.ts**: Tightly coupled to GitHub/Octokit
- **vaultOps.ts**: Local file operations

**Problems**:
- No architectural layers
- Hardcoded GitHub dependencies
- Mixed concerns (local + remote in same class)
- Hard to test, extend, or add new providers

### New Architecture (After Refactoring)
- **Domain Layer**: Models and repository interfaces
- **Application Layer**: Services (orchestration)
- **Infrastructure Layer**: Provider implementations (GitHub, future: GitLab, etc.)
- **Presentation Layer**: Plugin adapter

**Benefits**:
- Clear separation of concerns
- Provider-agnostic interfaces
- Easy to test and extend
- Multi-provider support ready

## Migration Steps

### Step 1: Update Settings

Add `gitProvider` field to your settings interface:

```typescript
export interface FitSettings {
    gitProvider: GitProviderType;  // NEW - defaults to "github"
    pat: string;
    owner: string;
    // ... rest of fields
}
```

### Step 2: Replace Old Classes with Adapter

**Old Way**:
```typescript
import { Fit } from 'src/fit';
import { FitSync } from 'src/fitSync';
import { VaultOperations } from 'src/vaultOps';

const vaultOps = new VaultOperations(this.app.vault);
const fit = new Fit(settings, localStore, vaultOps);
const fitSync = new FitSync(fit, vaultOps, saveCallback);

// Sync
await fitSync.sync(fitNotice);
```

**New Way**:
```typescript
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

// Sync
const result = await adapter.sync({
    onMessage: (msg) => fitNotice.setMessage(msg)
});
```

### Step 3: Handle Sync Results

The new `SyncResult` provides structured information:

```typescript
const result = await adapter.sync(progress);

if (result.success) {
    console.log(`Sync completed in ${result.getDurationMs()}ms`);
    console.log(`Files modified: ${result.getSuccessfulOperations().length}`);
    console.log(`Conflicts resolved: ${result.conflictsResolved}`);

    // Save updated state
    const newState = adapter.getStateStore();
    await this.saveLocalStore(newState);
} else {
    console.error('Sync failed:', result.errors);
    const failed = result.getFailedOperations();
    failed.forEach(op => {
        console.error(`Failed: ${op.path} - ${op.error}`);
    });
}
```

### Step 4: Update Settings UI

Add provider selection dropdown:

```typescript
import { GitProviderFactory } from 'src/infrastructure/git/GitProviderFactory';

new Setting(containerEl)
    .setName('Git Provider')
    .setDesc('Choose your git hosting provider')
    .addDropdown(dropdown => {
        const implemented = GitProviderFactory.getImplementedProviders();
        const supported = GitProviderFactory.getSupportedProviders();

        implemented.forEach(provider => {
            dropdown.addOption(provider, provider.toUpperCase());
        });

        // Show future providers as disabled
        supported.forEach(provider => {
            if (!implemented.includes(provider)) {
                dropdown.addOption(provider, `${provider.toUpperCase()} (coming soon)`);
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

## Complete Example

### Full Plugin Class After Migration

```typescript
import { Plugin } from 'obsidian';
import { FitPluginAdapter } from 'src/presentation/FitPluginAdapter';
import FitNotice from 'src/fitNotice';
import FitSettingTab from 'src/fitSetting';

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
                await this.saveLocalStore(this.adapter.getStateStore());
            } else {
                notice.setMessage(`Sync failed: ${result.errors.join(', ')}`);
            }
        } catch (error) {
            notice.setMessage(`Sync error: ${error.message}`);
        }
    }

    async saveSettings() {
        await this.saveData({
            settings: this.settings,
            localStore: this.localStore
        });

        // Reinitialize adapter with new settings
        this.adapter.updateSettings({
            gitProvider: this.settings.gitProvider,
            pat: this.settings.pat,
            owner: this.settings.owner,
            repo: this.settings.repo,
            branch: this.settings.branch,
            deviceName: this.settings.deviceName,
        });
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

## Backward Compatibility

- ✅ Old files remain untouched during migration
- ✅ Existing settings preserved
- ✅ No breaking changes to stored data
- ✅ Can run side-by-side during transition

## Testing Checklist

After migration, test:

- [ ] Plugin loads with existing settings
- [ ] `gitProvider` defaults to "github" for existing users
- [ ] Push-only sync works
- [ ] Pull-only sync works
- [ ] Bidirectional sync works
- [ ] Conflict resolution works
- [ ] State persists correctly between sessions
- [ ] Settings updates trigger adapter reinitialization

## Troubleshooting

### "Sync service not initialized"
**Solution**: Call `adapter.initialize()` after creating the adapter.

### "GitLab provider not yet implemented"
**Solution**: Only GitHub is currently implemented. Stay tuned for other providers.

### State not persisting
**Solution**: Call `saveLocalStore(adapter.getStateStore())` after successful sync.

### Adapter not using updated settings
**Solution**: Call `adapter.updateSettings()` after saving settings.

## Cleanup After Migration

Once migration is complete and tested:

1. Remove old files:
   - `src/fit.ts`
   - `src/fitSync.ts`
   - `src/fitPush.ts`
   - `src/fitPull.ts`
   - `src/vaultOps.ts` (if no longer used)

2. Update imports throughout codebase

3. Remove this migration document

4. Celebrate! 🎉
