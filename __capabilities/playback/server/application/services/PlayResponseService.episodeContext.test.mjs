// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { PlayResponseService } from './PlayResponseService.mjs';

/** A /play answer for a TV episode names its show and season as content ids (episodeContext.mjs). */
describe('PlayResponseService episode context', () => {
  const svc = new PlayResponseService({ mediaProgressMemory: null, now: () => Date.parse('2026-12-09T12:00:00Z') });
  it('an episode answers showId/seasonId/showTitle/seasonTitle', () => {
    const response = svc.toPlayResponse({ id: 'plex:266151', source: 'plex', title: 'Hospital', resumable: true, mediaUrl: '/x.mpd', mediaType: 'dash_video', duration: 420,
      metadata: { type: 'episode', grandparentId: '59493', parentId: '59494', grandparentTitle: 'Bluey (2018)', parentTitle: 'Season 1' } });
    expect(response).toMatchObject({ showId: 'plex:59493', seasonId: 'plex:59494', showTitle: 'Bluey (2018)', seasonTitle: 'Season 1' });
  });
  it('a movie answers none', () => {
    const response = svc.toPlayResponse({ id: 'plex:5', source: 'plex', title: 'A film', mediaUrl: '/x.mpd', mediaType: 'dash_video', duration: 4000,
      metadata: { type: 'movie' } });
    expect(response).not.toHaveProperty('showId');
  });
  it("an episode answers its series block (series.mjs), and a film none", () => {
    const series = { title: 'Sample Courses', season: { number: 5, title: 'Talking With Kids', of: 5 }, episode: { number: 2, of: 31 } };
    const response = svc.toPlayResponse({ id: 'plex:1002', source: 'plex', title: 'Lecture 2', resumable: true, mediaUrl: '/x.mpd', mediaType: 'dash_video', duration: 600,
      metadata: { type: 'episode', series } });
    expect(response.series).toEqual(series);
    const film = svc.toPlayResponse({ id: 'plex:5', source: 'plex', title: 'A film', mediaUrl: '/x.mpd', mediaType: 'dash_video', duration: 4000, metadata: { type: 'movie' } });
    expect(film).not.toHaveProperty('series');
  });
});
