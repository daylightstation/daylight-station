import { describe, expect, it, vi } from 'vitest';
import { SourcePlaybackStreamGateway } from './SourcePlaybackStreamGateway.mjs';

const quiet = { info() {}, warn() {}, sampled() {} };
const registryOf = (sources) => ({
  resolve: (contentId) => {
    const [source, ...rest] = contentId.split(':');
    return sources[source] ? { adapter: sources[source], localId: rest.join(':') } : null;
  },
});

describe('SourcePlaybackStreamGateway', () => {
  it('an unknown source is unsupported', async () => {
    const gateway = new SourcePlaybackStreamGateway({ registry: registryOf({}), logger: quiet });
    await expect(gateway.mint({ contentId: 'nope:1', quality: 'auto' })).resolves.toEqual({ kind: 'unsupported' });
  });

  it('a source with no mintStream hook is unsupported', async () => {
    const gateway = new SourcePlaybackStreamGateway({ registry: registryOf({ files: {} }), logger: quiet });
    await expect(gateway.mint({ contentId: 'files:a.mp4', quality: 'auto' })).resolves.toEqual({ kind: 'unsupported' });
  });

  it('routes the request to the source by its local id', async () => {
    const mintStream = vi.fn(async () => ({ kind: 'found', url: '/u', streamSessionId: null, deliveredQuality: '240' }));
    const gateway = new SourcePlaybackStreamGateway({ registry: registryOf({ plex: { mintStream } }), logger: quiet });
    const result = await gateway.mint({ contentId: 'plex:41', quality: '240', startSec: 0, tracks: { audioStreamId: '9' } });
    expect(mintStream).toHaveBeenCalledWith('41', { quality: '240', startSec: 0, tracks: { audioStreamId: '9' } });
    expect(result).toEqual({ kind: 'found', url: '/u', streamSessionId: null, deliveredQuality: '240' });
  });

  it('passes a source failure through', async () => {
    const mintStream = async () => ({ kind: 'transient', reason: 'metadata-unavailable' });
    const gateway = new SourcePlaybackStreamGateway({ registry: registryOf({ plex: { mintStream } }), logger: quiet });
    await expect(gateway.mint({ contentId: 'plex:41', quality: 'auto' })).resolves.toEqual({ kind: 'transient', reason: 'metadata-unavailable' });
  });
});

describe('SourcePlaybackStreamGateway.release', () => {
  const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

  it('asks the item\'s source to release, and passes its provider keys', async () => {
    const releaseStream = vi.fn(async () => ({ released: true, providerKeys: [ID] }));
    const gateway = new SourcePlaybackStreamGateway({ registry: registryOf({ plex: { releaseStream } }), logger: quiet });
    await expect(gateway.release({ streamSessionId: ID, contentId: 'plex:41' })).resolves.toEqual({ released: true, providerKeys: [ID] });
    expect(releaseStream).toHaveBeenCalledWith(ID);
  });

  it('a source with no releaseStream, or no content id, releases nothing', async () => {
    const gateway = new SourcePlaybackStreamGateway({ registry: registryOf({ files: {} }), logger: quiet });
    await expect(gateway.release({ streamSessionId: ID, contentId: 'files:a.mp4' })).resolves.toEqual({ released: false, providerKeys: [] });
    await expect(gateway.release({ streamSessionId: ID })).resolves.toEqual({ released: false, providerKeys: [] });
  });
});
