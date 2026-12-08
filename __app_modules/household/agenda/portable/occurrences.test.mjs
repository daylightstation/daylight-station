import { describe, it, expect } from 'vitest';
import { meetingDatesFrom, currentOccurrence, addDays } from './occurrences.mjs';

const calendar = { frequency: 'weekly', timezone: 'America/Los_Angeles', meeting_day: 'sunday', rollover: '03:00' };
const at = (iso) => new Date(iso);

describe('meetingDatesFrom', () => {
  it('lists consecutive meeting dates on or after a date', () => {
    expect(meetingDatesFrom({ calendar, from: '2026-12-08', count: 3 }))
      .toEqual(['2026-12-13', '2026-12-20', '2026-12-27']);
  });
  it('works for any weekday', () => {
    const wednesday = { ...calendar, meeting_day: 'wednesday' };
    expect(meetingDatesFrom({ calendar: wednesday, from: '2026-12-08', count: 2 }))
      .toEqual(['2026-12-09', '2026-12-16']);
  });
  it('includes the start date when it is a meeting date', () => {
    expect(meetingDatesFrom({ calendar, from: '2026-12-13', count: 1 })).toEqual(['2026-12-13']);
  });
  it('refuses an unknown meeting day', () => {
    expect(() => meetingDatesFrom({ calendar: { ...calendar, meeting_day: 'someday' }, from: '2026-12-08', count: 1 }))
      .toThrow(RangeError);
  });
});

describe('currentOccurrence', () => {
  it('is today on the meeting day', () => {
    // Sun 20:00 local
    expect(currentOccurrence({ now: at('2026-12-14T04:00:00Z'), calendar }).date).toBe('2026-12-13');
  });
  it('is today at 23:59 on the meeting day', () => {
    const result = currentOccurrence({ now: at('2026-12-14T07:59:00Z'), calendar });
    expect(result).toEqual({ date: '2026-12-13', heldOn: '2026-12-13', isToday: true });
  });
  it('stays current until rollover the next morning', () => {
    // Mon 02:59, then Mon 03:00
    expect(currentOccurrence({ now: at('2026-12-14T10:59:00Z'), calendar }).date).toBe('2026-12-13');
    expect(currentOccurrence({ now: at('2026-12-14T11:00:00Z'), calendar }).date).toBe('2026-12-20');
  });
  it('is the coming meeting mid-week', () => {
    const result = currentOccurrence({ now: at('2026-12-09T20:00:00Z'), calendar });
    expect(result).toEqual({ date: '2026-12-13', heldOn: '2026-12-13', isToday: false });
  });
  it('skips a skipped date', () => {
    const occurrences = { '2026-12-13': { skipped: true } };
    expect(currentOccurrence({ now: at('2026-12-09T20:00:00Z'), calendar, occurrences }).date).toBe('2026-12-20');
  });
  it('follows held_on', () => {
    const occurrences = { '2026-12-13': { held_on: '2026-12-14' } };
    // Mon 20:00 local
    const result = currentOccurrence({ now: at('2026-12-15T04:00:00Z'), calendar, occurrences });
    expect(result).toEqual({ date: '2026-12-13', heldOn: '2026-12-14', isToday: true });
  });
  it('holds across both DST changes and the year end', () => {
    expect(currentOccurrence({ now: at('2026-03-08T20:00:00Z'), calendar }).date).toBe('2026-03-08');
    expect(currentOccurrence({ now: at('2026-11-01T20:00:00Z'), calendar }).date).toBe('2026-11-01');
    expect(currentOccurrence({ now: at('2026-12-31T20:00:00Z'), calendar }).date).toBe('2027-01-03');
  });
  it('works for a series that meets on another weekday', () => {
    const wednesday = { ...calendar, meeting_day: 'wednesday' };
    // Thu 01:00 local, before rollover
    expect(currentOccurrence({ now: at('2026-12-10T09:00:00Z'), calendar: wednesday }).date).toBe('2026-12-09');
    // Thu 12:00 local
    expect(currentOccurrence({ now: at('2026-12-10T20:00:00Z'), calendar: wednesday }).date).toBe('2026-12-16');
  });
});

describe('addDays', () => {
  it('crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('equivalence with the Monday-week rule', () => {
  it('selects the same week except Monday before rollover', async () => {
    const { weekOf } = await import('../server/domain/calendar.mjs');
    const hourFormat = new Intl.DateTimeFormat('en-GB', {
      timeZone: calendar.timezone, weekday: 'short', hour: '2-digit', hour12: false,
    });
    let compared = 0;
    for (let hour = 0; hour < 24 * 28; hour += 1) {
      const now = new Date(Date.UTC(2026, 10, 16, 8 + hour));
      const monday = weekOf({ instant: now, timezone: calendar.timezone });
      const meeting = currentOccurrence({ now, calendar }).date;
      const local = hourFormat.format(now);
      const beforeRollover = local.startsWith('Mon') && Number(local.slice(-2)) < 3;
      if (!beforeRollover) {
        expect(meeting).toBe(addDays(monday, 6));
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(24 * 27);
  });
});

describe('currentOccurrence after a change of meeting day', () => {
  it('never offers a date on the new day before since', () => {
    // Mon Dec 7, 20:00: the series moved to Mondays from Dec 14.
    const monday = { ...calendar, meeting_day: 'monday', since: '2026-12-14' };
    expect(currentOccurrence({ now: at('2026-12-08T04:00:00Z'), calendar: monday }))
      .toMatchObject({ date: '2026-12-14', isToday: false });
    expect(currentOccurrence({ now: at('2026-12-08T04:00:00Z'), calendar: { ...monday, since: undefined } }))
      .toMatchObject({ date: '2026-12-07', isToday: true });
  });
});
