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
