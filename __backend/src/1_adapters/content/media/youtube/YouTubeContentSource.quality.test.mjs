// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { YouTubeContentSource } from './YouTubeContentSource.mjs';
import { YouTubeAdapter } from './YouTubeAdapter.mjs';
import { PIPED_STREAMS } from './fixtures/pipedStreams.fixture.mjs';

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const VID = 'Fx7uR2sQ0aB';

/** The real Piped adapter over a faked HTTP boundary (the hand-written fixture). */
function setup({ data = PIPED_STREAMS, localFiles = null } = {}) {
  const get = vi.fn(async () => ({ data }));
  const piped = new YouTubeAdapter({ host: 'http://piped.invalid', httpClient: { get }, logger: quiet });
  const source = new YouTubeContentSource({ pipedAdapter: piped, localFiles, logger: quiet });
  return { source, get };
}

describe('YouTubeContentSource.qualityOptions', () => {
  it('a video resolved through Piped announces its rungs from the same lookup', async () => {
    const { source, get } = setup();
    const item = await source.getItem(`youtube:${VID}`);
    expect((await source.qualityOptions(item)).map((o) => o.id)).toEqual(['auto', '1080', '720', '480', '360', '240', 'audio']);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('an unresolved queue row reads only the cache: never a lookup of its own', async () => {
    const { source, get } = setup();
    const row = { id: `youtube:${VID}`, mediaType: 'video', mediaUrl: null, metadata: {} };
    expect(await source.qualityOptions(row)).toEqual([{ id: 'auto' }]);
    expect(get).not.toHaveBeenCalled();
    await source.getItem(VID);
    expect((await source.qualityOptions(row)).length).toBe(7);
  });

  it('a fetched file plays as it is: auto only', async () => {
    const localFiles = { find: async () => ({ mediaUrl: '/api/v1/proxy/media/stream/share/x.mp4', height: 720, duration: 754 }) };
    const { source } = setup({ localFiles });
    expect(await source.qualityOptions(await source.getItem(VID))).toEqual([{ id: 'auto' }]);
  });
});

describe('YouTubeContentSource.mintStream', () => {
  it('auto is unchanged: the muxed 360p stream through the proxy', async () => {
    const { source } = setup();
    const result = await source.mintStream(VID, { quality: 'auto' });
    expect(result).toMatchObject({ kind: 'found', deliveredQuality: '360', streamSessionId: null });
    expect(result.url).toMatch(/^\/api\/v1\/proxy\/stream\?src=/);
    expect(decodeURIComponent(result.url)).toContain('itag=18');
    expect(result.document).toBeUndefined();
  });

  it('a rung is a one-rung DASH manifest of that picture plus the sound', async () => {
    const { source } = setup();
    const result = await source.mintStream(VID, { quality: '480' });
    expect(result).toMatchObject({ kind: 'found', deliveredQuality: '480', document: { contentType: 'application/dash+xml' } });
    expect(result.document.body).toContain('id="v135"');
    expect(result.document.body).toContain('id="a140"');
    expect(result.document.body).not.toContain('id="v137"');
  });

  it('a web cap on auto picks the rung at or under it', async () => {
    const { source } = setup();
    const result = await source.mintStream(VID, { quality: 'auto', caps: { maxResolution: '720' } });
    expect(result.deliveredQuality).toBe('720');
  });

  it('audio only is the sound alone', async () => {
    const { source } = setup();
    const result = await source.mintStream(VID, { quality: 'audio' });
    expect(result.deliveredQuality).toBe('audio');
    expect(result.document.body).not.toContain('contentType="video"');
  });

  it('a video with no DASH formats cannot play a rung; a fetched file plays whole', async () => {
    const { source } = setup({ data: { ...PIPED_STREAMS, audioStreams: [] } });
    expect(await source.mintStream(VID, { quality: '720' })).toEqual({ kind: 'not_found', reason: 'no-dash-formats' });
    const localFiles = { find: async () => ({ mediaUrl: '/api/v1/proxy/media/stream/share/x.mp4' }) };
    const local = setup({ localFiles }).source;
    expect(await local.mintStream(VID, { quality: '720' })).toEqual({
      kind: 'found', url: '/api/v1/proxy/media/stream/share/x.mp4', streamSessionId: null, deliveredQuality: 'source',
    });
  });

  it('a list id is not a stream', async () => {
    const { source } = setup();
    expect(await source.mintStream('list/PLabcdefghijklmnop', {})).toEqual({ kind: 'not_found', reason: 'not-a-video' });
  });
});

describe('YouTubeContentSource.describePlayback', () => {
  it('no quality: the proxied stream, whole timeline (unchanged)', async () => {
    const { source } = setup();
    const item = await source.getItem(VID);
    expect(source.describePlayback(item, {})).toEqual({ contentTimeline: { rendererStartSeconds: 0, contentStartSeconds: 0 } });
  });

  it('a rung, audio only or a cap becomes the neutral stream request as DASH', async () => {
    const { source } = setup();
    const item = await source.getItem(VID);
    for (const quality of [{ quality: '720' }, { quality: 'audio' }, { maxResolution: '480' }]) {
      expect(source.describePlayback(item, quality)).toEqual({
        mediaUrl: `/api/v1/stream/youtube:${VID}/manifest.mpd`, mediaType: 'video', format: 'dash_video',
        contentTimeline: { rendererStartSeconds: 0, contentStartSeconds: 0 },
      });
    }
  });
});

describe('Piped with no combined stream', () => {
  const noMuxed = { ...PIPED_STREAMS, videoStreams: PIPED_STREAMS.videoStreams.filter((v) => v.itag !== 18) };

  it('still resolves through Piped: auto plays as DASH, the rungs announced', async () => {
    const { source, get } = setup({ data: noMuxed });
    const item = await source.getItem(VID);
    expect(item.metadata).toMatchObject({ strategy: 'piped', autoDash: true });
    expect(item).toMatchObject({ mediaUrl: `/api/v1/stream/youtube:${VID}/manifest.mpd`, mediaType: 'video', title: 'Fixture lecture', duration: 754 });
    expect((await source.qualityOptions(item)).map((o) => o.id)).toEqual(['auto', '1080', '720', '480', '360', '240', 'audio']);
    const result = await source.mintStream(`${VID}/manifest.mpd`, { quality: 'auto' });
    expect(result).toMatchObject({ kind: 'found', deliveredQuality: '720' });
    expect(result.document.body).toContain('id="v136"');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('Piped with no picture and sound to pair falls through (no stream source: the embed)', async () => {
    const { source } = setup({ data: { ...noMuxed, audioStreams: [] } });
    expect((await source.getItem(VID)).mediaType).toBe('webview');
  });
});
