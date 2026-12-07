import { describe, it, expect } from 'vitest';
import { anchorDay, localDay, activeSeason, NAMED_SEASONS } from '#shared/calendar/seasonCalendar.mjs';

const day = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 86400000);
const la = (iso) => localDay(new Date(iso), 'America/Los_Angeles');

describe('seasonCalendar', () => {
  it('computes thanksgiving anchors', () => {
    expect(anchorDay('thanksgiving', 2026)).toBe(day(2026, 11, 26));
    expect(anchorDay('thanksgiving+1', 2026)).toBe(day(2026, 11, 27));
    expect(anchorDay('thanksgiving', 2027)).toBe(day(2027, 11, 25));
  });

  it('christmas season runs day after Thanksgiving through Epiphany', () => {
    const c = [NAMED_SEASONS.christmas];
    expect(activeSeason(c, la('2026-11-26T20:00:00-08:00'))).toBeNull();
    expect(activeSeason(c, la('2026-11-27T08:00:00-08:00'))).not.toBeNull();
    expect(activeSeason(c, la('2027-01-01T12:00:00-08:00'))).not.toBeNull();
    expect(activeSeason(c, la('2027-01-06T12:00:00-08:00'))).not.toBeNull();
    expect(activeSeason(c, la('2027-01-07T12:00:00-08:00'))).toBeNull();
  });

  it('localDay reports the local weekday', () => {
    expect(la('2026-12-07T07:30:00Z').weekday).toBe('sun');
  });

  it('thanksgiving falls on the 4th Thursday across years', () => {
    expect(anchorDay('thanksgiving', 2024)).toBe(day(2024, 11, 28));
    expect(anchorDay('thanksgiving', 2028)).toBe(day(2028, 11, 23));
    expect(anchorDay('thanksgiving', 2029)).toBe(day(2029, 11, 22));
  });
});
