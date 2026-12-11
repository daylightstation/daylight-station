import { describe, it, expect, vi } from 'vitest';
import { RecordPlaybackChoice } from './RecordPlaybackChoice.mjs';
import { ResolvePlaybackSettings } from './ResolvePlaybackSettings.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';
import { InfrastructureError } from '#system/utils/errors/index.mjs';

function store(initial = {}) {
  let doc = initial;
  return {
    findPreferences: async () => doc,
    savePreferences: vi.fn(async (_p, d) => { doc = d; }),
    get doc() { return doc; },
  };
}
const resolver = {
  contextFor: async ({ intent }) => ({
    personId: 'kc', collectionKey: 'plex:643800', contentClass: 'spoken', intent: intent ?? 'default', libraryId: 'plex/17_lectures',
    resolved: true, intentKnown: true,
  }),
};
const quiet = { info: vi.fn(), debug: vi.fn(), warn: vi.fn() };
const make = (s, r = resolver) => new RecordPlaybackChoice({ preferenceRepository: s, settingsResolver: r, logger: quiet });

describe('RecordPlaybackChoice', () => {
  it('remembers a speed for this course under this intent', async () => {
    const s = store();
    await make(s).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', choice: { playbackRate: 2 } });
    expect(s.doc.collections['plex:643800'].default).toEqual({ playbackRate: 2 });
  });

  it('a choice while driving is saved under drive and leaves default alone', async () => {
    const s = store({ collections: { 'plex:643800': { default: { playbackRate: 2 } } } });
    await make(s).execute({ contentId: 'plex:643861', intent: 'drive', choice: { quality: '240p' } });
    expect(s.doc.collections['plex:643800']).toEqual({ default: { playbackRate: 2 }, drive: { quality: '240' } });
  });

  it('"for all lectures" writes the class default', async () => {
    const s = store();
    await make(s).execute({ contentId: 'plex:643861', scope: 'class', choice: { playbackRate: 1.5 } });
    expect(s.doc.classDefaults.spoken).toEqual({ playbackRate: 1.5 });
  });

  it('refuses a bad value', async () => {
    await expect(make(store()).execute({ contentId: 'plex:1', choice: { playbackRate: 9 } })).rejects.toThrow(ValidationError);
  });

  it('refuses a choice that names no setting, and writes nothing', async () => {
    const s = store();
    await expect(make(s).execute({ contentId: 'plex:1', choice: {} })).rejects.toThrow(ValidationError);
    await expect(make(s).execute({ contentId: 'plex:1', choice: { foo: 1 } })).rejects.toThrow(ValidationError);
    await expect(make(s).execute({ contentId: 'plex:1' })).rejects.toThrow(ValidationError);
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('refuses an unknown scope', async () => {
    const s = store();
    await expect(make(s).execute({ contentId: 'plex:1', scope: 'everything', choice: { playbackRate: 2 } })).rejects.toThrow(ValidationError);
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('does not change the stored document in place', async () => {
    const initial = { collections: { 'plex:643800': { default: { playbackRate: 2 } } } };
    const s = store(initial);
    await make(s).execute({ contentId: 'plex:643861', choice: { quality: '720' } });
    expect(initial.collections['plex:643800'].default).toEqual({ playbackRate: 2 });
    expect(s.doc.collections['plex:643800'].default).toEqual({ playbackRate: 2, quality: '720' });
  });

  it('with no person, saves nothing and says why', async () => {
    const noOne = { contextFor: async () => ({ personId: null, collectionKey: 'x', contentClass: 'screen', intent: 'default' }) };
    const s = store();
    const r = await make(s, noOne).execute({ contentId: 'plex:1', choice: { playbackRate: 1.5 } });
    expect(r).toEqual({ saved: false, reason: 'no-person' });
    expect(s.doc).toEqual({});
  });

  it('refuses a __proto__ content id end to end and pollutes nothing', async () => {
    const real = new ResolvePlaybackSettings({
      contentCatalog: { resolveSource: () => null, resolve: () => null, getItem: async () => null, progressNamespace: async () => null },
      preferenceRepository: store(),
      contextPolicy: { intentDefaults: (id) => (id === 'default' ? {} : null), contentClassFor: () => 'screen', collectionDefaults: () => ({}), libraryDefaults: () => ({}), ceilingFor: () => null },
      viewerDirectory: { personFor: () => 'kc' },
      logger: quiet,
    });
    const s = store();
    await expect(make(s, real).execute({ contentId: '__proto__', choice: { playbackRate: 2 } })).rejects.toThrow(ValidationError);
    expect(({}).default).toBeUndefined();
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('never writes a prototype key, whatever the context says', async () => {
    const s = store();
    const evil = { contextFor: async () => ({ ...(await resolver.contextFor({})), collectionKey: '__proto__' }) };
    await expect(make(s, evil).execute({ contentId: 'plex:1', choice: { playbackRate: 2 } })).rejects.toThrow(ValidationError);
    expect(({}).default).toBeUndefined();
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('an item that cannot be resolved saves nothing', async () => {
    const s = store();
    const missing = { contextFor: async () => ({ ...(await resolver.contextFor({})), collectionKey: 'plex:1', resolved: false }) };
    expect(await make(s, missing).execute({ contentId: 'plex:1', choice: { playbackRate: 2 } })).toEqual({ saved: false, reason: 'item-unresolved' });
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('a choice under an unconfigured intent saves nothing', async () => {
    const s = store();
    const unknown = { contextFor: async () => ({ ...(await resolver.contextFor({})), intent: 'default', intentKnown: false }) };
    expect(await make(s, unknown).execute({ contentId: 'plex:1', intent: 'nope', choice: { playbackRate: 2 } })).toEqual({ saved: false, reason: 'unknown-intent' });
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('a corrupt preferences file propagates and nothing is written', async () => {
    const s = { findPreferences: async () => { throw new InfrastructureError('bad', { code: 'CORRUPT_PREFERENCES' }); }, savePreferences: vi.fn() };
    await expect(make(s).execute({ contentId: 'plex:1', choice: { playbackRate: 2 } })).rejects.toMatchObject({ code: 'CORRUPT_PREFERENCES' });
    expect(s.savePreferences).not.toHaveBeenCalled();
  });

  it('with no logger given, writes nothing to the console', async () => {
    const spies = ['debug', 'info', 'warn', 'log'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await new RecordPlaybackChoice({ preferenceRepository: store(), settingsResolver: resolver }).execute({ contentId: 'plex:1', choice: { playbackRate: 2 } });
    for (const spy of spies) { expect(spy).not.toHaveBeenCalled(); spy.mockRestore(); }
  });
});

