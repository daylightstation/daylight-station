import { describe, expect, it } from 'vitest';
import { withExplicitStart } from './dashStreamUrl.js';

describe('withExplicitStart', () => {
  const video = { mediaType: 'dash_video', mediaUrl: '/api/v1/stream/plex:643870?session=s1' };

  it('a video stream started at an explicit place is transcoded from there (start=)', () => {
    expect(withExplicitStart(video, 978.6).mediaUrl).toBe('/api/v1/stream/plex:643870?session=s1&start=978');
  });
  it('replaces a resume start the server put on the stream', () => {
    const resumed = { ...video, mediaUrl: '/api/v1/stream/plex:643870?start=120&session=s1' };
    expect(withExplicitStart(resumed, 978).mediaUrl).toBe('/api/v1/stream/plex:643870?start=978&session=s1');
  });
  it('leaves audio, other urls, and a start at the top alone', () => {
    const audio = { mediaType: 'audio', mediaUrl: '/api/v1/stream/plex:5' };
    expect(withExplicitStart(audio, 50)).toBe(audio);
    const hls = { mediaType: 'video', mediaUrl: 'https://cdn.example/x.m3u8' };
    expect(withExplicitStart(hls, 50)).toBe(hls);
    expect(withExplicitStart(video, 0)).toBe(video);
    expect(withExplicitStart(video, null)).toBe(video);
    expect(withExplicitStart(null, 5)).toBe(null);
  });
});
