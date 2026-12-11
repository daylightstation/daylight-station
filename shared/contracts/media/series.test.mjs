import { describe, expect, it } from 'vitest';
import { seriesOf, seriesShapeErrors } from './series.mjs';

// A course's lecture, as the adapter describes it (a named season inside a show of courses).
const lecture = {
  id: 'plex:1002', source: 'plex', title: 'Why It Matters',
  metadata: {
    type: 'episode',
    series: { title: 'Sample Courses', season: { number: 5, title: 'Talking With Kids', of: 5 }, episode: { number: 2, of: 31 } },
  },
};

describe('seriesOf', () => {
  it("returns the item's neutral series block", () => {
    expect(seriesOf(lecture)).toEqual({
      title: 'Sample Courses', season: { number: 5, title: 'Talking With Kids', of: 5 }, episode: { number: 2, of: 31 },
    });
  });

  it('keeps only the parts it knows, and leaves out a count it was not given', () => {
    expect(seriesOf({ metadata: { series: { title: 'A Show', episode: { number: 3 }, extra: 'x' } } }))
      .toEqual({ title: 'A Show', episode: { number: 3 } });
  });

  it('an item with no episode number has no series line', () => {
    expect(seriesOf({ metadata: { series: { title: 'A Show', season: { number: 1 } } } })).toBeNull();
    expect(seriesOf({ metadata: { type: 'movie' } })).toBeNull();
    expect(seriesOf(null)).toBeNull();
  });

  it('drops a count below the number, a non-integer and a blank title', () => {
    expect(seriesOf({ metadata: { series: { title: ' ', season: { number: 2.5, title: '' }, episode: { number: 9, of: 4 } } } }))
      .toEqual({ episode: { number: 9 } });
  });

  it('keeps a specials season (number 0) by its title', () => {
    expect(seriesOf({ metadata: { series: { title: 'A Show', season: { number: 0, title: 'Specials' }, episode: { number: 1 } } } }))
      .toEqual({ title: 'A Show', season: { number: 0, title: 'Specials' }, episode: { number: 1 } });
  });
});

describe('seriesShapeErrors', () => {
  it('passes an item with no series, and a well-formed one', () => {
    expect(seriesShapeErrors({})).toEqual([]);
    expect(seriesShapeErrors({ series: null })).toEqual([]);
    expect(seriesShapeErrors({ series: seriesOf(lecture) })).toEqual([]);
  });

  it('names a series without an episode number', () => {
    expect(seriesShapeErrors({ series: { title: 'A Show' } })).toEqual(['PlayableItem.series.episode.number: required positive integer']);
  });
});
