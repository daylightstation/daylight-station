import { describe, it, expect } from 'vitest';
import { collectionKeyOf } from './collectionKeyOf.mjs';

const episode = { id: 'plex:643861', source: 'plex', metadata: { type: 'episode', grandparentId: '643800', parentId: '643850' } };

describe('collectionKeyOf', () => {
  it('prefers the household list it was played from', () => {
    expect(collectionKeyOf(episode, { listId: 'lectures-week' })).toBe('list:lectures-week');
  });
  it('an episode belongs to its show', () => {
    expect(collectionKeyOf(episode)).toBe('plex:643800');
  });
  it('a track belongs to its album', () => {
    expect(collectionKeyOf({ id: 'plex:9', source: 'plex', metadata: { type: 'track', albumId: '7' } })).toBe('plex:7');
  });
  it('anything else with a parent belongs to the parent', () => {
    expect(collectionKeyOf({ id: 'files:a/b.mp4', source: 'files', metadata: { parentId: 'files:a' } })).toBe('files:a');
  });
  it('an orphan is its own collection', () => {
    expect(collectionKeyOf({ id: 'youtube:xyz', metadata: {} })).toBe('youtube:xyz');
  });
  it('never uses a title', () => {
    expect(collectionKeyOf({ id: 'plex:1', metadata: { album: 'Abbey Road' } })).toBe('plex:1');
  });
});
