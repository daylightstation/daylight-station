import { it, expect } from 'vitest';
import { lifelogDigest } from './lifelogDigest.mjs';
it('names calendar events, workouts and places from the source summaries', () => {
  expect(lifelogDigest([
    { source: 'checkins', text: 'LOCATION CHECK-INS (1):\n  - 2:27 PM: Central Station (Rail Station) in Springfield' },
    { source: 'calendar', text: 'CALENDAR EVENTS (1):\n  - 7:00 PM-8:00 PM: Book club at the library (1.0h) [Family Calendar]' },
    { source: 'strava', text: 'STRAVA ACTIVITIES (1):\n  - 06:18 am: Morning Run (Run) - 32 minutes, avg HR 140' }
  ])).toBe('📅 Book club at the library, 7:00 PM\n🏃 Morning Run, 32 min\n📍 Central Station');
});
it('returns nothing for unknown sources or malformed text, and caps the length', () => {
  expect(lifelogDigest([{ source: 'nutrition', text: '  - 1200 kcal' }, { source: 'strava', text: 'no list' }])).toBe('');
  expect(lifelogDigest(undefined)).toBe('');
  const many = { source: 'calendar', text: Array.from({ length: 6 }, (_, i) => `  - 9:00 AM: Event ${i}`).join('\n') };
  expect(lifelogDigest([many]).split('\n')).toHaveLength(4);
});

it('reads the stored calendar shape: duration, place and all-day events', () => {
  const text = 'CALENDAR EVENTS (3):\n  - 6:30 AM-7:30 AM: Team Meeting (1.0h) at Sample Hall, 1 Sample St, Sample City [Work]\n  - All Day: Store trip [Family]\n  - 9:00 AM-11:00 AM: Service (2.0h) at Sample Hall';
  expect(lifelogDigest([{ source: 'calendar', text }])).toBe('📅 Team Meeting, 6:30 AM\n📅 Store trip\n📅 Service, 9:00 AM');
});
