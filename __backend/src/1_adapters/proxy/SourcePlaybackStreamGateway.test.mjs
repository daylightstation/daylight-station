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
