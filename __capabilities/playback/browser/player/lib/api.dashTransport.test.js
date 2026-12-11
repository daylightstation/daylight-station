import { describe, expect, it } from 'vitest';
import { withDashTransport } from './api.js';

describe('withDashTransport', () => {
  it('a video whose stream is a .mpd manifest renders in <dash-video>', () => {
    const youtube = { id: 'youtube:Fx7uR2sQ0aB', mediaType: 'video', format: 'dash_video',
      mediaUrl: '/api/v1/stream/youtube:Fx7uR2sQ0aB/manifest.mpd?session=s1', seconds: 300 };
    expect(withDashTransport(youtube)).toMatchObject({ mediaType: 'dash_video', format: 'dash_video', seconds: 300 });
    expect(withDashTransport({ ...youtube, format: 'video' }).mediaType).toBe('dash_video');
  });

  it('anything else is left as it is', () => {
    const progressive = { mediaType: 'video', format: 'video', mediaUrl: '/api/v1/proxy/stream?src=https%3A%2F%2Fcdn%2Fa.mpd' };
    expect(withDashTransport(progressive)).toBe(progressive);
    const plex = { mediaType: 'dash_video', mediaUrl: '/api/v1/stream/plex:1' };
    expect(withDashTransport(plex)).toBe(plex);
    expect(withDashTransport(null)).toBeNull();
  });
});
