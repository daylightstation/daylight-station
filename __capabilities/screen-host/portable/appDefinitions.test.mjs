import { describe, it, expect } from 'vitest';
import { SCREEN_APP_DEFINITIONS } from './appDefinitions.mjs';
import { SCREEN_APP_IDS } from './appIds.mjs';
import { AppRegistryAdapter } from '../../content-catalog/server/adapters/providers/app-registry/AppRegistryAdapter.mjs';

describe('screen app definitions', () => {
  it('define every app the screens offer, and no other', () => {
    expect(Object.keys(SCREEN_APP_DEFINITIONS).sort()).toEqual([...SCREEN_APP_IDS].sort());
  });

  it('let the content catalog find every screen app, with or without a parameter', async () => {
    const adapter = new AppRegistryAdapter({ apps: SCREEN_APP_DEFINITIONS });
    for (const id of SCREEN_APP_IDS) {
      expect(await adapter.getItem(`app:${id}`), id).not.toBeNull();
    }
    expect((await adapter.getItem('app:party-games/charades:family')).title).toBe('Party Games');
    expect((await adapter.getItem('app:weekly-review')).title).toBe('Weekly Review');
  });
});
