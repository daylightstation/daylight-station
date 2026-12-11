import { describe, expect, it } from 'vitest';
import { RegistryContentCatalogGateway } from "./RegistryContentCatalogGateway.mjs";

describe('RegistryContentCatalogGateway prewarm compatibility', () => {
  it('owns the legacy unsupported-provider reason returned to the API', async () => {
    const source = { source: 'poem' };
    const registry = {
      get: (name) => name === 'poem' ? source : null,
      list: () => ['poem'],
      getByProvider: () => [],
      getByCategory: () => [],
    };
    const catalog = new RegistryContentCatalogGateway({ registry });

    await expect(catalog.preparePlayback(
      { source: 'poem', localId: 'remedy/01' },
      { id: 'poem:remedy/01' },
      { startOffset: 0 },
    )).resolves.toEqual({ kind: 'unsupported', reason: 'not plex' });
  });

  it('answers from the source alone whether playback can be prepared', () => {
    const plex = { source: 'plex', loadMediaUrl: async () => ({ url: '/x.mpd' }) };
    const youtube = { source: 'youtube' };
    const registry = {
      get: (name) => ({ plex, youtube })[name] ?? null,
      list: () => ['plex', 'youtube'],
    };
    const catalog = new RegistryContentCatalogGateway({ registry });

    expect(catalog.playbackPreparation({ source: 'plex', localId: '1' })).toEqual({ supported: true });
    expect(catalog.playbackPreparation({ source: 'youtube', localId: 'V-pMq-Grr0A' }))
      .toEqual({ supported: false, reason: 'not plex' });
    expect(catalog.playbackPreparation(null)).toEqual({ supported: false, reason: 'not plex' });
  });
});

describe('RegistryContentCatalogGateway.qualityOptions', () => {
  const registryOf = (source) => ({ get: (name) => (name === source.source ? source : null), list: () => [source.source] });

  it('a source without the hook announces only auto', async () => {
    const catalog = new RegistryContentCatalogGateway({ registry: registryOf({ source: 'poem' }) });
    await expect(catalog.qualityOptions({ id: 'poem:x' }, { source: 'poem', localId: 'x' })).resolves.toEqual([{ id: 'auto' }]);
  });

  it('a source with the hook answers for its item', async () => {
    const source = { source: 'plex', qualityOptions: async () => [{ id: 'auto' }, { id: '480', format: 'hls' }] };
    const catalog = new RegistryContentCatalogGateway({ registry: registryOf(source) });
    await expect(catalog.qualityOptions({ id: 'plex:1' }, { source: 'plex', localId: '1' }))
      .resolves.toEqual([{ id: 'auto' }, { id: '480', format: 'hls' }]);
  });

  it('a source whose hook answers nothing announces only auto', async () => {
    const source = { source: 'plex', qualityOptions: () => null };
    const catalog = new RegistryContentCatalogGateway({ registry: registryOf(source) });
    await expect(catalog.qualityOptions({ id: 'plex:1' }, { source: 'plex', localId: '1' })).resolves.toEqual([{ id: 'auto' }]);
  });
});
