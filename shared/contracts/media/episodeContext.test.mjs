import { describe, expect, it } from 'vitest';
import { episodeContextOf, presentedEpisodeContext, episodeContextShapeErrors } from './episodeContext.mjs';

const episode = {
  id: 'plex:266151', source: 'plex', title: 'Hospital',
  metadata: { type: 'episode', grandparentId: '59493', parentId: '59494', grandparentTitle: 'Bluey (2018)', parentTitle: 'Season 1' },
};

describe('episodeContextOf', () => {
  it('qualifies the show and season ids with the episode source', () => {
    expect(episodeContextOf(episode)).toEqual({ showId: 'plex:59493', seasonId: 'plex:59494', showTitle: 'Bluey (2018)', seasonTitle: 'Season 1' });
  });
  it('a song has a parent and grandparent but no show', () => {
    expect(episodeContextOf({ id: 'plex:9', source: 'plex', metadata: { type: 'track', grandparentId: '1', parentId: '2', parentTitle: 'Album' } })).toEqual({});
    expect(episodeContextOf({ id: 'plex:9' })).toEqual({});
  });
  it('takes the source from the id when the item names none', () => {
    expect(episodeContextOf({ id: 'plex:266151', metadata: { type: 'episode', grandparentId: 59493 } })).toEqual({ showId: 'plex:59493' });
  });
});

describe('presentedEpisodeContext / shape', () => {
  it('reads the first source that carries a show or season', () => {
    expect(presentedEpisodeContext(null, { title: 'x' }, { showId: 'plex:1', seasonTitle: 'Season 2', other: 1 })).toEqual({ showId: 'plex:1', seasonTitle: 'Season 2' });
    expect(presentedEpisodeContext({})).toEqual({});
  });
  it('refuses an unqualified id', () => {
    expect(episodeContextShapeErrors({ showId: '59493' })).toHaveLength(1);
    expect(episodeContextShapeErrors({ showId: 'plex:59493', seasonId: 'plex:59494' })).toEqual([]);
  });
});
