import { describe, expect, it, vi } from 'vitest';
import { PlexAdapter } from './PlexAdapter.mjs';

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const film = {
  ratingKey: '42', type: 'movie', title: 'Fixture film', duration: 5_400_000,
  Media: [{ width: 1920, height: 1080, bitrate: 6000, videoCodec: 'h264', audioCodec: 'aac', container: 'mp4',
    Part: [{ id: '7', key: '/library/parts/7/file.mp4', container: 'mp4', Stream: [
      { streamType: 1, codec: 'h264', width: 1920, height: 1080, bitDepth: 8 },
      { streamType: 2, codec: 'aac', channels: 2 },
    ] }] }],
};

function plexWith(metadata = film, protocol = 'hls') {
  const decisions = [];
  const plex = new PlexAdapter({ host: 'plex.test', token: 'test-secret', protocol, logger: quiet }, { httpClient: { request() {} } });
  plex.client = {
    getMetadata: vi.fn(async () => ({ MediaContainer: { Metadata: [metadata] } })),
    request: vi.fn(async (path) => {
      decisions.push(new URL(path, 'http://plex.test'));
      return { MediaContainer: { generalDecisionCode: '2000', transcodeDecisionCode: '1000', Video: [{ Media: [{ Part: [{ key: '/library/parts/7/file.mp4' }] }] }] } };
    }),
  };
  return { plex, decisions };
}

describe('PlexAdapter.mintStream — the neutral request', () => {
  it('quality 240 caps the transcode at the 240 rung', async () => {
    const { plex } = plexWith();
    const result = await plex.mintStream('42', { quality: '240' });
    const params = new URL(result.url, 'http://x').searchParams;
    expect(params.get('maxVideoBitrate')).toBe('320');
    expect(params.get('videoResolution')).toBe('426x240');
    expect(params.get('maxVideoResolution')).toBe('240');
    expect(result).toMatchObject({ kind: 'found', deliveredQuality: '240', streamSessionId: null });
  });

  it('the lower of the rung and the caps wins', async () => {
    const { plex } = plexWith();
    const result = await plex.mintStream('42', { quality: '720', caps: { maxVideoBitrate: 1500 } });
    const params = new URL(result.url, 'http://x').searchParams;
    expect(params.get('maxVideoBitrate')).toBe('1500');
    expect(params.get('maxVideoResolution')).toBe('720');
  });

  it('auto keeps the direct-play policy and says it sends the source', async () => {
    const { plex } = plexWith();
    const result = await plex.mintStream('42', { quality: 'auto' });
    expect(result.url).toContain('/library/parts/7/file.mp4');
    expect(result.deliveredQuality).toBe('source');
  });

  it('a named stream session is the Plex session identifier, on the decision and the URL', async () => {
    const { plex, decisions } = plexWith();
    const result = await plex.mintStream('42', { quality: '480', streamSessionId: 'abcd-1234-efgh', session: 'phone-1' });
    expect(new URL(result.url, 'http://x').searchParams.get('X-Plex-Session-Identifier')).toBe('abcd-1234-efgh');
    expect(decisions.at(-1).searchParams.get('X-Plex-Session-Identifier')).toBe('abcd-1234-efgh');
    expect(result.streamSessionId).toBe('abcd-1234-efgh');
  });

  it('a 720p source asked at auto through a transcode delivers 720, not the 1080 cap', async () => {
    const hevc = { ...film, Media: [{ ...film.Media[0], width: 1280, height: 720, videoCodec: 'hevc', Part: [{ ...film.Media[0].Part[0], Stream: [
      { streamType: 1, codec: 'hevc', width: 1280, height: 720, bitDepth: 10 }, { streamType: 2, codec: 'aac', channels: 2 }] }] }] };
    const { plex } = plexWith(hevc);
    const result = await plex.mintStream('42', { quality: 'auto' });
    expect(result.url).toContain('/transcode/universal/start');
    expect(result.deliveredQuality).toBe('720');
  });

  it('starts at startSec on DASH', async () => {
    const { plex } = plexWith(film, 'dash');
    const result = await plex.mintStream('42', { quality: '480', startSec: 300 });
    expect(new URL(result.url, 'http://x').searchParams.get('offset')).toBe('300');
  });

  it('a metadata failure is transient; a missing item is not found', async () => {
    const { plex } = plexWith();
    plex.client.getMetadata = vi.fn(async () => { throw new Error('ECONNRESET'); });
    await expect(plex.mintStream('42', {})).resolves.toMatchObject({ kind: 'transient' });
    plex.client.getMetadata = vi.fn(async () => ({ MediaContainer: { Metadata: [] } }));
    await expect(plex.mintStream('42', {})).resolves.toMatchObject({ kind: 'not_found', reason: 'metadata-missing' });
  });
});
