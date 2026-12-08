import { describe, it, expect } from 'vitest';
import { formatMeetingLabel, occurrenceLabel } from './labels.mjs';

describe('formatMeetingLabel', () => {
  it('names a meeting date by weekday, month and day, with no timezone shift', () => {
    expect(formatMeetingLabel('2026-12-13')).toBe('Sun Dec 13');
    expect(formatMeetingLabel('2026-01-07')).toBe('Wed Jan 7');
  });

  it('gives nothing for a value that is not a date', () => {
    expect(formatMeetingLabel('ap_123')).toBeUndefined();
    expect(formatMeetingLabel(null)).toBeUndefined();
  });
});

describe('occurrenceLabel', () => {
  it('says "Tonight" for the meeting of the day, else its date', () => {
    expect(occurrenceLabel({ date: '2026-12-13', isToday: true })).toBe('Tonight');
    expect(occurrenceLabel({ date: '2026-12-13', isToday: false })).toBe('Sun Dec 13');
  });
});
