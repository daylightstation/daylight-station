import { describe, it, expect, vi } from 'vitest';
import { ResolvePlaybackSettings } from './ResolvePlaybackSettings.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';

const item = { id: 'plex:643861', source: 'plex', metadata: { type: 'episode', grandparentId: '643800' } };
// Same shape as RegistryContentCatalogGateway: resolveSource(source, compoundId) -> { source, localId } | null.
const catalog = (overrides = {}) => ({
  resolveSource: vi.fn((source, localId) => (source === 'plex' ? { source, localId } : null)),
  resolve: vi.fn(() => null),
  getItem: vi.fn(async () => item),
  progressNamespace: vi.fn(async () => 'plex/17_lectures'),
  ...overrides,
});
const policy = {
  intentDefaults: (id) => (id === 'drive' ? { quality: 'audio' } : id === 'default' ? {} : null),
  contentClassFor: vi.fn(({ libraryId }) => (libraryId === 'plex/17_lectures' ? 'spoken' : 'screen')),
  collectionDefaults: () => ({}),
  libraryDefaults: () => ({}),
  ceilingFor: ({ network }) => (network === 'metered' ? '480' : null),
};
const prefs = (doc) => ({ findPreferences: async () => doc, savePreferences: async () => {} });
const viewers = { personFor: ({ deviceId }) => (deviceId === 'fleet:phone' ? 'kc' : null) };
const quiet = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
const make = (doc = {}, contentCatalog = catalog()) => new ResolvePlaybackSettings({
  contentCatalog, preferenceRepository: prefs(doc), contextPolicy: policy, viewerDirectory: viewers, logger: quiet,
});

describe('ResolvePlaybackSettings', () => {
  it('resolves a remembered course speed for the phone owner', async () => {
    const uc = make({ collections: { 'plex:643800': { default: { playbackRate: 2, quality: '480' } } } });
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.context).toEqual({ personId: 'kc', collectionKey: 'plex:643800', contentClass: 'spoken', intent: 'default', libraryId: 'plex/17_lectures' });
    expect(r.settings.playbackRate).toEqual({ value: 2, source: 'remembered' });
  });

  it('looks the item up the way RecordPlaybackProgress does', async () => {
    const c = catalog();
    await make({}, c).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(c.resolveSource).toHaveBeenCalledWith('plex', 'plex:643861');
    expect(c.getItem).toHaveBeenCalledWith({ source: 'plex', localId: 'plex:643861' }, 'plex:643861');
    expect(c.progressNamespace).toHaveBeenCalledWith({ source: 'plex', localId: 'plex:643861' }, 'plex:643861');
  });

  it('driving keeps the course speed and takes audio', async () => {
    const uc = make({ collections: { 'plex:643800': { default: { playbackRate: 2 } } } });
    const r = await uc.execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', intent: 'drive' });
    expect(r.settings.playbackRate.value).toBe(2);
    expect(r.settings.quality.value).toBe('audio');
  });

  it('a metered network caps quality', async () => {
    const r = await make().execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', network: 'metered' });
    expect(r.settings.quality).toMatchObject({ value: '480', capped: true });
  });

  it('an unknown person still resolves, from config and class only', async () => {
    const r = await make({ collections: { 'plex:643800': { default: { playbackRate: 2 } } } })
      .execute({ contentId: 'plex:643861', deviceId: 'living-room' });
    expect(r.context.personId).toBeNull();
    expect(r.settings.playbackRate).toEqual({ value: 1, source: 'class' });
  });

  it('an unknown intent falls back to default', async () => {
    const r = await make().execute({ contentId: 'plex:643861', deviceId: 'fleet:phone', intent: 'nope' });
    expect(r.context.intent).toBe('default');
  });

  it('an item that cannot be resolved still answers, keyed by its content id', async () => {
    policy.contentClassFor.mockClear();
    const c = catalog({ resolveSource: vi.fn(() => null) });
    const r = await make({}, c).execute({ contentId: 'mystery:42', deviceId: 'fleet:phone' });
    expect(r.context).toMatchObject({ collectionKey: 'mystery:42', libraryId: null, contentClass: 'screen' });
    expect(policy.contentClassFor).toHaveBeenCalledWith({ collectionKey: 'mystery:42', libraryId: null, mediaKind: null });
    expect(r.settings.playbackRate).toEqual({ value: 1, source: 'class' });
  });

  it('a source that has no such item still answers, keyed by its content id', async () => {
    const r = await make({}, catalog({ getItem: vi.fn(async () => null) })).execute({ contentId: 'plex:404', deviceId: 'fleet:phone' });
    expect(r.context.collectionKey).toBe('plex:404');
  });

  it('a failing lookup is logged and treated as no answer', async () => {
    quiet.warn.mockClear();
    const c = catalog({
      getItem: vi.fn(async () => { throw new Error('plex down'); }),
      progressNamespace: vi.fn(async () => { throw new Error('plex down'); }),
    });
    const r = await make({}, c).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(r.context).toMatchObject({ collectionKey: 'plex:643861', libraryId: null, contentClass: 'screen' });
    expect(quiet.warn).toHaveBeenCalledWith('playback.settings.item_lookup_failed', expect.objectContaining({ contentId: 'plex:643861' }));
  });

  it('falls back to resolve(contentId) when the prefix names no source', async () => {
    const c = catalog({ resolveSource: vi.fn(() => null), resolve: vi.fn(() => ({ source: 'plex', localId: '643861' })) });
    const r = await make({}, c).execute({ contentId: 'plex:643861', deviceId: 'fleet:phone' });
    expect(c.resolve).toHaveBeenCalledWith('plex:643861');
    expect(r.context.collectionKey).toBe('plex:643800');
  });

  it('refuses a missing content id', async () => {
    await expect(make().execute({ contentId: '', deviceId: 'fleet:phone' })).rejects.toThrow(ValidationError);
  });
});
