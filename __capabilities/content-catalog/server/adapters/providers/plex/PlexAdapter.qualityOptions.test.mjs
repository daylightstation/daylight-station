import { describe, expect, it, vi } from 'vitest';
import { PlexAdapter } from './PlexAdapter.mjs';

function adapter(protocol = 'hls') {
  return new PlexAdapter(
    { host: 'http://plex.test:32400', token: 't', protocol, logger: { error: vi.fn(), warn: vi.fn() } },
    { httpClient: { get: vi.fn(), post: vi.fn() }, logger: { error: vi.fn(), warn: vi.fn() } },
  );
}

const withAudio = [{ key: '/library/parts/9/file.mp4', Stream: [{ streamType: 1 }, { streamType: 2 }] }];
const video = (width, height, Part = withAudio) => ({
  id: 'plex:41', localId: '41', mediaType: 'dash_video',
  metadata: { type: 'episode', Media: [{ width, height, videoCodec: 'h264', Part }] },
});
const ids = (options) => options.map((o) => o.id);

describe('PlexAdapter.qualityOptions — what an item announces', () => {
  it('a 720p episode offers nothing above 720', () => {
    expect(ids(adapter().qualityOptions(video(1280, 720)))).toEqual(['auto', '720', '480', '360', '240', 'audio']);
  });

  it('a 4K film tops out at 1080 (never transcoded above it)', () => {
    expect(ids(adapter().qualityOptions(video(3840, 2160)))).toEqual(['auto', '1080', '720', '480', '360', '240', 'audio']);
  });

  it('a scope frame is judged by the box that holds it', () => {
    expect(ids(adapter().qualityOptions(video(1280, 536)))[1]).toBe('720');
  });

  it('a track offers only auto', () => {
    const track = { id: 'plex:7', localId: '7', mediaType: 'audio', metadata: { type: 'track', Media: [{ audioCodec: 'mp3', Part: withAudio }] } };
    expect(adapter().qualityOptions(track)).toEqual([{ id: 'auto' }]);
  });

  it('a video with no audio part offers no audio', () => {
    expect(ids(adapter().qualityOptions(video(854, 480, [{ key: '/library/parts/9/file.mp4', Stream: [{ streamType: 1 }] }]))))
      .toEqual(['auto', '480', '360', '240']);
  });

  it('names the format of each option', () => {
    const options = adapter('dash').qualityOptions(video(854, 480));
    expect(options).toEqual([
      { id: 'auto' }, { id: '480', format: 'dash' }, { id: '360', format: 'dash' }, { id: '240', format: 'dash' },
      { id: 'audio', format: 'hls' },
    ]);
  });

  it('a video without known dimensions offers up to 1080', () => {
    expect(ids(adapter().qualityOptions(video(undefined, undefined)))[1]).toBe('1080');
  });
});
