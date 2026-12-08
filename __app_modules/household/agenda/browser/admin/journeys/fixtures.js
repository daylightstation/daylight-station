// fixtures.js — two invented series for the journey tests: one meets on the
// first weekday of the calendar's week, one mid-week, with different rows.
// App inputs name apps the screen registry knows, so they render by name.
import { WEEKDAYS } from '../../../portable/occurrences.mjs';

const TIMEZONE = 'UTC';

function row(title, item, rule, extra = {}) {
  return { title, item, rule, span: { from: '2026-01-01', until: null }, ...extra };
}

/** Meets weekly on WEEKDAYS[0]; "now" is the evening of a meeting day. */
export function eveningSeries() {
  const series = {
    series_id: 'series-a',
    title: 'Family Night',
    status: 'active',
    calendar: { frequency: 'weekly', timezone: TIMEZONE, meeting_day: WEEKDAYS[0], rollover: '03:00' },
  };
  const program = {
    schema: 'agenda-program/v2',
    household_id: 'household-1',
    series_id: 'series-a',
    revision: 4,
    people: [
      { id: 'p1', person: { kind: 'user', id: 'person-1' } },
      { id: 'p2', person: { kind: 'user', id: 'person-2' } },
    ],
    sections: [{ uid: 'main', rows: ['opening', 'featured', 'review', 'story', 'game'] }],
    rows: {
      opening: row('Opening song', {}, { kind: 'pick', when_empty: 'hold' }, {
        cells: { '2026-01-04': { input: 'src:song/1' } },
      }),
      featured: row('Featured', { action: 'Open' }, { kind: 'rotate', over: 'people', value: 'app:bank/{person.id}' }),
      review: row('Review', { input: 'app:weekly-review', action: 'Open' }, { kind: 'repeat' }),
      story: row('Story', { action: 'Play' }, { kind: 'next', within: 'src:show/1' }),
      game: row('Game', { input: 'app:gratitude', action: 'Open' }, { kind: 'repeat' }),
    },
    occurrences: {},
  };
  const held = {
    '2025-12-28': {
      opening: { input: 'src:song/9' },
      featured: { input: 'app:bank/person-2', action: 'Open' },
      review: { input: 'app:weekly-review', action: 'Open' },
      story: { input: 'src:episode/1', action: 'Play' },
      game: { input: 'app:gratitude', action: 'Open' },
    },
  };
  const sequences = { story: ['src:episode/1', 'src:episode/2', 'src:episode/3', 'src:episode/4', 'src:episode/5'] };
  // 2026-01-04 is a meeting day; 19:00 is the evening of it.
  const now = () => new Date('2026-01-04T19:00:00Z');
  return { series, program, held, sequences, now, sources: { 'src:show/1': 'Show One' } };
}

/** Meets weekly on WEEKDAYS[3]; "now" is two days before a meeting. */
export function midweekSeries() {
  const series = {
    series_id: 'series-b',
    title: 'Study Club',
    status: 'active',
    calendar: { frequency: 'weekly', timezone: TIMEZONE, meeting_day: WEEKDAYS[3], rollover: '03:00' },
  };
  const program = {
    schema: 'agenda-program/v2',
    household_id: 'household-1',
    series_id: 'series-b',
    revision: 1,
    people: [],
    sections: [{ uid: 'first', rows: ['warmup', 'reading'] }, { uid: 'second', title: 'After', rows: ['chores'] }],
    rows: {
      warmup: row('Warm-up', { input: 'src:item/1', action: 'Play' }, { kind: 'repeat' }),
      reading: row('Reading', {}, { kind: 'pick', when_empty: 'off' }),
      chores: row('Chores check', { input: 'app:wrapup', action: 'Open' }, { kind: 'repeat' }),
    },
    occurrences: {},
  };
  // 2026-01-05 is two days before the 2026-01-07 meeting.
  const now = () => new Date('2026-01-05T12:00:00Z');
  return { series, program, held: {}, sequences: {}, now, sources: {} };
}
