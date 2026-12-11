import { describe, it, expect } from 'vitest';
import { libraryKindOf, isOrderedWork, libraryKindMap } from './orderedWork.mjs';

describe('item-declared library kind', () => {
  const kinds = libraryKindMap({ Music: 'music' });
  it('an item may declare its own kind', () => {
    expect(libraryKindOf({ metadata: { libraryKind: 'books' } }, kinds)).toBe('book');
  });
  it('a declared kind outside the known set is ignored', () => {
    expect(libraryKindOf({ metadata: { libraryKind: 'podcasts' } }, kinds)).toBe(null);
  });
  it('declared books are an ordered work even with no library config', () => {
    const parts = [{ metadata: { libraryKind: 'books' } }, { metadata: { libraryKind: 'books' } }];
    expect(isOrderedWork(parts, new Map())).toBe(true);
  });
  it('a Plex library still decides when the item declares nothing', () => {
    expect(libraryKindOf({ metadata: { librarySectionTitle: 'Music' } }, kinds)).toBe('music');
  });
  it('with no config, items that name a library and declare nothing are not an ordered work', () => {
    const parts = [{ metadata: { librarySectionTitle: 'Audiobooks' } }];
    expect(isOrderedWork(parts, new Map())).toBe(false);
    expect(isOrderedWork(parts, null)).toBe(false);
    expect(isOrderedWork([{ metadata: {} }], new Map())).toBe(false);
  });
  it('a declared book mixed with songs is not an ordered work', () => {
    const items = [{ metadata: { libraryKind: 'books' } }, { metadata: { librarySectionTitle: 'Music' } }];
    expect(isOrderedWork(items, kinds)).toBe(false);
  });
  it('a declared kind is trimmed and case-folded', () => {
    expect(libraryKindOf({ metadata: { libraryKind: ' Books ' } }, kinds)).toBe('book');
  });
  it('a non-string declared kind is ignored: the library decides', () => {
    expect(libraryKindOf({ metadata: { libraryKind: 7, librarySectionTitle: 'Music' } }, kinds)).toBe('music');
    expect(libraryKindOf({ metadata: { libraryKind: { a: 1 } } }, kinds)).toBe(null);
  });
  it('no metadata, or no item: no kind', () => {
    expect(libraryKindOf({ metadata: null }, kinds)).toBe(null);
    expect(libraryKindOf(undefined, kinds)).toBe(null);
  });
  it('a declared kind wins over the configured library', () => {
    expect(libraryKindOf({ metadata: { libraryKind: 'books', librarySectionTitle: 'Music' } }, kinds)).toBe('book');
  });
  it('declared music is not an ordered work', () => {
    expect(isOrderedWork([{ metadata: { libraryKind: 'music' } }], new Map())).toBe(false);
  });
});

describe('the in-order rule (media kinds)', () => {
  it('old books and talks library values keep their ordered-work behaviour', () => {
    const kinds = libraryKindMap({ Audiobooks: 'books', Speech: 'talks' });
    expect(isOrderedWork([{ metadata: { librarySectionTitle: 'Audiobooks' } }], kinds)).toBe(true);
    expect(isOrderedWork([{ metadata: { librarySectionTitle: 'Speech' } }], kinds)).toBe(true);
    expect(libraryKindOf({ metadata: { librarySectionTitle: 'Audiobooks' } }, kinds)).toBe('book');
  });
  it('course, poems and scripture libraries play in order; show, film and sessions do not', () => {
    const kinds = libraryKindMap({ Lectures: 'course', Poetry: 'poems', Scripture: 'scripture', TV: 'show', Movies: 'film', Fitness: 'sessions' });
    for (const title of ['Lectures', 'Poetry', 'Scripture']) {
      expect(isOrderedWork([{ metadata: { librarySectionTitle: title } }], kinds)).toBe(true);
    }
    for (const title of ['TV', 'Movies', 'Fitness']) {
      expect(isOrderedWork([{ metadata: { librarySectionTitle: title } }], kinds)).toBe(false);
    }
  });
  it('a declared mediaKind or a kind: label decides before the library', () => {
    const kinds = libraryKindMap({ Music: 'music' });
    expect(isOrderedWork([{ metadata: { mediaKind: 'poems' } }], kinds)).toBe(true);
    expect(isOrderedWork([{ metadata: { labels: ['kind:course'], librarySectionTitle: 'Music' } }], kinds)).toBe(true);
    expect(isOrderedWork([{ metadata: { mediaKind: 'hymns' } }], kinds)).toBe(false);
  });
});
