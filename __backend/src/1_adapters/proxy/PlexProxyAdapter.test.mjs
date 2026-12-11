import { describe, expect, it, vi } from 'vitest';
import { PlexProxyAdapter } from './PlexProxyAdapter.mjs';

/**
 * Playlist art fallback.
 *
 * Once the content adapter prefers a playlist's custom `thumb` over its auto
 * `composite`, the handful of playlists whose thumb field is set but whose image
 * file is missing upstream (321212, 347692, 672290 on this server) would render
 * a broken <img>. Plex stamps both fields with the same key, so the composite is
 * derivable from the thumb path — recover it on the 404 rather than guessing at
 * request time which playlists have real art.
 */

function adapter() {
  return new PlexProxyAdapter({ host: 'http://plex.test:32400', token: 'tok' });
}

describe('PlexProxyAdapter playlist art fallback', () => {
  it('falls back from a missing playlist thumb to the auto composite', () => {
    expect(adapter().getFallbackPath('/library/metadata/321212/thumb/1788294115', 404))
      .toBe('/playlists/321212/composite/1788294115');
  });

  it('keeps the fallback for a thumb reached through the proxy prefix', () => {
    expect(adapter().getFallbackPath('/api/v1/proxy/plex/library/metadata/321212/thumb/9', 404))
      .toBe('/playlists/321212/composite/9');
  });

  it('offers no fallback when the thumb resolves', () => {
    expect(adapter().getFallbackPath('/library/metadata/672606/thumb/1788293999', 200))
      .toBeNull();
  });

  it('asks for the item\'s own ancestor art when the composite is missing too (not a playlist)', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ MediaContainer: { Metadata: [{}] } }) }));
    const a = new PlexProxyAdapter({ host: 'http://plex:32400', token: 't' }, { fetch });
    expect(await a.getFallbackPath('/playlists/321212/composite/1788294115', 404)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('offers no fallback for non-thumb paths', () => {
    expect(adapter().getFallbackPath('/library/metadata/321212', 404)).toBeNull();
    expect(adapter().getFallbackPath('/photo/:/transcode?url=x', 404)).toBeNull();
  });

  it('offers no fallback for a non-numeric rating key', () => {
    expect(adapter().getFallbackPath('/library/metadata/..%2Fetc/thumb/9', 404)).toBeNull();
  });
});

// 2026-10-07: HLS refusals are invisible — the manifest answers 200 and the
// refusal surfaces later as a transcode SEGMENT 404, which the proxy passed
// through as a plain 404 (only /library/parts/... was replaced with 503).
describe('PlexProxyAdapter transcode segment refusals', () => {
  const SEGMENTS = [
    '/video/:/transcode/universal/session/abc-123/base/00012.ts',
    '/video/:/transcode/universal/session/abc-123/base/00012.ts?X-Plex-Token=t',
    '/api/v1/proxy/plex/video/:/transcode/universal/session/abc-123/0/12.m4s',
    '/video/:/transcode/universal/session/abc-123/base/header',
  ];

  it('replaces a persistent segment 404 with the same 503 source-unreadable as a part', () => {
    for (const path of SEGMENTS) {
      expect(adapter().getErrorReplacement(path, 404)).toMatchObject({
        status: 503,
        body: { reason: 'source-unreadable' },
      });
    }
  });

  it('retries a segment 404 briefly (3x) before replacing', () => {
    const a = adapter();
    expect(a.shouldRetry(404, 0, SEGMENTS[0])).toBe(true);
    expect(a.shouldRetry(404, 2, SEGMENTS[0])).toBe(true);
    expect(a.shouldRetry(404, 3, SEGMENTS[0])).toBe(false);
  });

  it('leaves other transcode and non-media 404s alone', () => {
    const a = adapter();
    expect(a.getErrorReplacement('/video/:/transcode/universal/start.m3u8?x=1', 404)).toBeNull();
    expect(a.getErrorReplacement('/video/:/transcode/universal/session/abc/base/00012.ts', 500)).toBeNull();
    // playlists are not segment files: their 404 is passed through
    expect(a.getErrorReplacement('/video/:/transcode/universal/session/abc/base/index.m3u8', 404)).toBeNull();
    expect(a.shouldRetry(404, 0, '/video/:/transcode/universal/session/abc/base/index.m3u8')).toBe(false);
    expect(a.getErrorReplacement('/library/metadata/1/thumb/2', 404)).toBeNull();
  });
});

// 2026-11-27: a re-encode delivered at ~0.68x real time and the proxy logged no
// throughput for it — only direct-play files were metered. Segments now are,
// per transcode session; the adapter names the session and the segment.
describe('PlexProxyAdapter.classifyMeteredPath', () => {
  const a = adapter();

  it('names an HLS .ts segment: session, variant, index, the requested 3 s', () => {
    expect(a.classifyMeteredPath('/video/:/transcode/universal/session/abc-123/base/00012.ts?X-Plex-Token=t'))
      .toEqual({
        kind: 'segment', sessionKey: 'abc-123', track: 'base', index: 12,
        mediaSeconds: 3, mediaSecondsSource: 'requested',
      });
  });

  it('names a DASH .m4s segment (behind the proxy prefix) without claiming a duration', () => {
    expect(a.classifyMeteredPath('/api/v1/proxy/plex/video/:/transcode/universal/session/abc-123/0/12.m4s'))
      .toEqual({
        kind: 'segment', sessionKey: 'abc-123', track: '0', index: 12,
        mediaSeconds: null, mediaSecondsSource: null,
      });
  });

  it('does not count init headers, playlists, decisions or start URLs as segments', () => {
    for (const path of [
      '/video/:/transcode/universal/session/abc-123/base/header',
      '/video/:/transcode/universal/session/abc-123/0/header',
      '/video/:/transcode/universal/session/abc-123/base/index.m3u8',
      '/video/:/transcode/universal/start.m3u8?path=x',
      '/video/:/transcode/universal/start.mpd?path=x',
      '/video/:/transcode/universal/decision?path=x',
      '/video/:/transcode/universal/session/abc-123/base/init.m4s',
    ]) expect(a.classifyMeteredPath(path)).toBeNull();
  });

  it('classifies a direct-play part as a stream, anything else as nothing', () => {
    expect(a.classifyMeteredPath('/library/parts/762015/1788293067/file.mp4')).toEqual({ kind: 'stream' });
    expect(a.classifyMeteredPath('/library/metadata/1')).toBeNull();
  });
});

// 2026-12-07: an episode (452949) whose own thumb file Plex lost 404'd on every
// Home load. After the playlist composite also misses, its season's image shows.
describe('PlexProxyAdapter ancestor thumb fallback', () => {
  const make = (fetch) => new PlexProxyAdapter({ host: 'http://plex:32400', token: 't' }, { fetch, logger: { warn() {}, debug() {} } });
  const answer = (item) => vi.fn(async () => ({ ok: true, json: async () => ({ MediaContainer: { Metadata: [item] } }) }));

  it('names the parent thumb when the composite of a non-playlist misses', async () => {
    const fetch = answer({ parentThumb: '/library/metadata/452895/thumb/1726228355', grandparentThumb: '/library/metadata/452894/thumb/1' });
    expect(await make(fetch).getFallbackPath('/playlists/452949/composite/1778942788', 404))
      .toBe('/library/metadata/452895/thumb/1726228355');
    expect(String(fetch.mock.calls[0][0])).toContain('/library/metadata/452949');
  });

  it('falls to the grandparent when there is no parent thumb', async () => {
    const fetch = answer({ grandparentThumb: '/library/metadata/452894/thumb/9' });
    expect(await make(fetch).getFallbackPath('/playlists/1/composite/2', 404)).toBe('/library/metadata/452894/thumb/9');
  });

  it('ignores an ancestor path that is not a plain thumb path', async () => {
    const fetch = answer({ parentThumb: 'http://evil/x', grandparentThumb: '/library/metadata/1/thumb/2?x=../' });
    expect(await make(fetch).getFallbackPath('/playlists/1/composite/2', 404)).toBeNull();
  });

  it('remembers the answer per rating key', async () => {
    const fetch = answer({ parentThumb: '/library/metadata/5/thumb/6' });
    const a = make(fetch);
    await a.getFallbackPath('/playlists/7/composite/8', 404);
    await a.getFallbackPath('/playlists/7/composite/8', 404);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('answers null when the lookup fails', async () => {
    const fetch = vi.fn(async () => { throw new Error('down'); });
    expect(await make(fetch).getFallbackPath('/playlists/7/composite/8', 404)).toBeNull();
  });
});

describe('PlexProxyAdapter released stream sessions (spec S4)', () => {
  const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const released = (key) => key === ID;
  const withStore = () => new PlexProxyAdapter({ host: 'http://plex.test:32400', token: 'tok' }, { isReleasedSession: released });

  it('a segment, header or playlist of a released session answers 410 without Plex', () => {
    for (const path of [
      `/video/:/transcode/universal/session/${ID}/base/00012.ts`,
      `/video/:/transcode/universal/session/${ID}/base/header`,
      `/video/:/transcode/universal/session/${ID}/base/index.m3u8?X-Plex-Token=x`,
      `/music/:/transcode/universal/session/${ID}/base/00001.ts`,
    ]) {
      expect(withStore().answerWithoutUpstream(path)).toEqual({
        status: 410,
        headers: { 'cache-control': 'no-store' },
        body: { error: 'Stream session released', reason: 'stream-session-released' },
      });
    }
  });

  it('an unknown session, or anything that is not a transcode session path, is forwarded', () => {
    expect(withStore().answerWithoutUpstream('/video/:/transcode/universal/session/other-uuid/base/00012.ts')).toBeNull();
    expect(withStore().answerWithoutUpstream(`/library/parts/1/2/file.mp4?session=${ID}`)).toBeNull();
    expect(adapter().answerWithoutUpstream(`/video/:/transcode/universal/session/${ID}/base/00012.ts`)).toBeNull();
  });
});
