// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { mp4IndexRanges, youtubeLadder, youtubeQualityOptions, ytDlpStreams } from './youtubeFormats.mjs';
import { YouTubeYtDlpLookup } from './YouTubeYtDlpLookup.mjs';
import { YouTubeContentSource } from './YouTubeContentSource.mjs';
import { pickPlayableFormat } from '../../../../../../__app_modules/media/media/server/adapters/YtDlpAdapter.mjs';
import { YTDLP_INFO, dashMp4Head } from './fixtures/ytDlpInfo.fixture.mjs';

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const VID = 'Fx7uR2sQ0aB';

/** What YtDlpAdapter.probe(url, { includeFormats: true }) answers for the fixture. */
const probeAnswer = (info = YTDLP_INFO) => {
  const chosen = pickPlayableFormat(info);
  return { title: info.title, duration: info.duration, thumbnail: info.thumbnail, url: chosen.url,
    protocol: chosen.protocol ?? null, formats: info.formats, isLive: info.is_live === true };
};
const headFetch = () => vi.fn(async () => new Response(dashMp4Head(), { status: 206 }));

function setup({ info = YTDLP_INFO, fetchFn = headFetch() } = {}) {
  const probe = vi.fn(async () => probeAnswer(info));
  const ytdlpLookup = new YouTubeYtDlpLookup({ probe, fetchFn, logger: quiet });
  const source = new YouTubeContentSource({ ytdlpLookup, logger: quiet });
  return { source, probe, fetchFn, ytdlpLookup };
}

describe('the yt-dlp format list on the same ladder', () => {
  it('maps to the same rungs and options as Piped would', () => {
    const ladder = youtubeLadder(ytDlpStreams(YTDLP_INFO));
    expect(Object.fromEntries([...ladder.rungs].map(([id, s]) => [id, s.itag])))
      .toEqual({ 1080: '299', 720: '298', 480: '135', 360: '134', 240: '133' });
    expect(ladder.audio.itag).toBe('140');
    expect(ladder.muxed).toBeNull();
    expect(youtubeQualityOptions(ladder)).toEqual([
      { id: 'auto' }, { id: '1080', format: 'dash' }, { id: '720', format: 'dash' }, { id: '480', format: 'dash' },
      { id: '360', format: 'dash' }, { id: '240', format: 'dash' }, { id: 'audio', format: 'dash' },
    ]);
  });

  it('leaves out HLS variants, storyboards, webm, DRC sound and DRM', () => {
    const { videoStreams, audioStreams } = ytDlpStreams(YTDLP_INFO);
    const ids = [...videoStreams, ...audioStreams].map((s) => s.itag);
    for (const gone of ['sb0', '233', '231', '244', '251', '140-drc']) expect(ids).not.toContain(gone);
    const drm = { ...YTDLP_INFO, formats: YTDLP_INFO.formats.map((f) => ({ ...f, has_drm: true })) };
    expect(youtubeQualityOptions(youtubeLadder(ytDlpStreams(drm)))).toEqual([{ id: 'auto' }]);
  });

  it('reads the init and index ranges from a DASH mp4 head', () => {
    expect(mp4IndexRanges(dashMp4Head())).toEqual({ initStart: 0, initEnd: 723, indexStart: 724, indexEnd: 2223 });
    expect(mp4IndexRanges(dashMp4Head().slice(0, 300))).toBeNull();
    expect(mp4IndexRanges(new Uint8Array(4))).toBeNull();
  });
});

describe('YouTubeYtDlpLookup', () => {
  it('one yt-dlp run per video, shared by concurrent asks and kept for the ladder', async () => {
    const { ytdlpLookup, probe } = setup();
    await Promise.all([ytdlpLookup.lookup(VID), ytdlpLookup.lookup(VID)]);
    expect((await ytdlpLookup.getLadder(VID)).rungs.size).toBe(5);
    expect(ytdlpLookup.peekLadder(VID).rungs.size).toBe(5);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledWith(`https://www.youtube.com/watch?v=${VID}`);
  });

  it('a failed run answers null and is not kept', async () => {
    const probe = vi.fn(async () => { throw new Error('yt-dlp exited 1'); });
    const lookup = new YouTubeYtDlpLookup({ probe, logger: quiet });
    expect(await lookup.lookup(VID)).toBeNull();
    expect(lookup.peek(VID)).toBeNull();
  });

  it('reads byte ranges from a stream head once, and refuses a private host', async () => {
    const fetchFn = headFetch();
    const lookup = new YouTubeYtDlpLookup({ probe: async () => null, fetchFn, logger: quiet });
    const stream = ytDlpStreams(YTDLP_INFO).videoStreams.find((s) => s.itag === '298');
    const a = await lookup.indexRanges(stream);
    const b = await lookup.indexRanges(stream);
    expect(a).toMatchObject({ itag: '298', initEnd: 723, indexStart: 724, indexEnd: 2223 });
    expect(b).toEqual(a);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][1].headers.Range).toBe('bytes=0-16383');
    expect(await lookup.indexRanges({ ...stream, url: 'https://10.0.0.1/videoplayback' })).toBeNull();
  });
});

describe('YouTubeContentSource on the yt-dlp path', () => {
  it('resolves through the lookup and announces the rungs from the same run', async () => {
    const { source, probe } = setup();
    const item = await source.getItem(`youtube:${VID}`);
    expect(item.metadata.strategy).toBe('ytdlp');
    expect(item.mediaUrl).toEqual({ kind: 'stream-proxy', sourceUrl: probeAnswer().url, profile: null });
    expect((await source.qualityOptions(item)).map((o) => o.id)).toEqual(['auto', '1080', '720', '480', '360', '240', 'audio']);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('auto is unchanged: the same yt-dlp pick through the proxy', async () => {
    const { source, fetchFn } = setup();
    const result = await source.mintStream(VID, { quality: 'auto' });
    expect(result).toMatchObject({ kind: 'found', deliveredQuality: 'source' });
    expect(decodeURIComponent(result.url)).toContain(probeAnswer().url);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('a rung is a DASH manifest whose ranges come from the stream heads', async () => {
    const { source, probe, fetchFn } = setup();
    const result = await source.mintStream(VID, { quality: '720' });
    expect(result).toMatchObject({ kind: 'found', deliveredQuality: '720', document: { contentType: 'application/dash+xml' } });
    expect(result.document.body).toContain('id="v298"');
    expect(result.document.body).toContain('id="a140"');
    expect(result.document.body).toContain('<SegmentBase indexRange="724-2223">');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('audio only reads the sound head alone', async () => {
    const { source, fetchFn } = setup();
    const result = await source.mintStream(VID, { quality: 'audio' });
    expect(result.deliveredQuality).toBe('audio');
    expect(result.document.body).not.toContain('contentType="video"');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('an unreadable head cannot play the rung', async () => {
    const { source } = setup({ fetchFn: vi.fn(async () => new Response('nope', { status: 403 })) });
    expect(await source.mintStream(VID, { quality: '480' })).toEqual({ kind: 'not_found', reason: 'index-unreadable' });
  });

  it('a live stream announces auto only', async () => {
    const { source } = setup({ info: { ...YTDLP_INFO, is_live: true } });
    const item = await source.getItem(VID);
    expect(item.isLive).toBe(true);
    expect(await source.qualityOptions(item)).toEqual([{ id: 'auto' }]);
  });

  it('a play at a rung describes the neutral stream request as DASH', async () => {
    const { source } = setup();
    const item = await source.getItem(VID);
    expect(source.describePlayback(item, { quality: '480' })).toMatchObject({ mediaUrl: `/api/v1/stream/youtube:${VID}`, mediaType: 'dash_video' });
    expect(source.describePlayback(item, {})).toEqual({ contentTimeline: { rendererStartSeconds: 0, contentStartSeconds: 0 } });
  });
});
