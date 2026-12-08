import { describe, expect, it } from 'vitest';
import {
  assertCustomTermsAllowed, endOfLocalDay, localDay, normalizeTerms, sameTerms, validUntilOf,
} from './ApprovalTerms.mjs';

const TZ = 'America/Los_Angeles';
const at = (iso) => Date.parse(iso);

describe('ApprovalTerms', () => {
  it('normalizes exactly one of minutes and until, with an optional scope', () => {
    expect(normalizeTerms({ minutes: 15 })).toEqual({ minutes: 15 });
    expect(normalizeTerms({ until: 'end_of_day', scope: { contentId: 'piano-game:skyline', label: 'Skyline' } }))
      .toEqual({ until: 'end_of_day', scope: { contentId: 'piano-game:skyline', label: 'Skyline' } });
    for (const bad of [{}, { minutes: 15, until: 'end_of_day' }, { minutes: 0 }, { minutes: 1.5 }, { until: 'tomorrow' },
      { minutes: 5, extra: 1 }, { minutes: 5, scope: { contentId: 'x' } }, null, []]) {
      expect(() => normalizeTerms(bad), JSON.stringify(bad)).toThrow(expect.objectContaining({ code: 'TERMS_INVALID' }));
    }
  });

  it('computes validUntil from minutes, an ISO time and the end of the local day', () => {
    const now = at('2026-12-07T10:00:00-08:00');
    expect(validUntilOf({ minutes: 15 }, { nowMs: now, timezone: TZ })).toBe(now + 15 * 60_000);
    expect(validUntilOf({ until: '2026-12-07T12:30:00-08:00' }, { nowMs: now, timezone: TZ })).toBe(at('2026-12-07T12:30:00-08:00'));
    expect(validUntilOf({ until: 'end_of_day' }, { nowMs: now, timezone: TZ })).toBe(at('2026-12-08T00:00:00-08:00'));
    expect(() => validUntilOf({ until: '2026-12-07T09:00:00-08:00' }, { nowMs: now, timezone: TZ }))
      .toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
  });

  it('ends the day at local midnight on a DST day (23 and 25 hour days)', () => {
    const springForward = at('2026-03-08T09:00:00-07:00');
    expect(endOfLocalDay(springForward, TZ)).toBe(at('2026-03-09T00:00:00-07:00'));
    const fallBack = at('2026-11-01T00:30:00-07:00');
    expect(endOfLocalDay(fallBack, TZ)).toBe(at('2026-11-02T00:00:00-08:00'));
    expect(localDay(at('2026-12-07T23:59:00-08:00'), TZ)).toBe('2026-12-07');
  });

  it('allows custom terms only within the conditions', () => {
    const conditions = { custom: ['minutes', 'until'], minutes: { min: 5, max: 60 } };
    expect(() => assertCustomTermsAllowed({ minutes: 30 }, conditions, null)).not.toThrow();
    expect(() => assertCustomTermsAllowed({ minutes: 90 }, conditions, null)).toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
    expect(() => assertCustomTermsAllowed({ minutes: 2 }, conditions, null)).toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
    const item = { contentId: 'piano-game:skyline', label: 'Skyline' };
    expect(() => assertCustomTermsAllowed({ minutes: 30, scope: item }, conditions, item)).toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
    const withScope = { ...conditions, custom: ['minutes', 'scope'] };
    expect(() => assertCustomTermsAllowed({ minutes: 30, scope: item }, withScope, item)).not.toThrow();
    expect(() => assertCustomTermsAllowed({ minutes: 30, scope: { contentId: 'other', label: 'Other' } }, withScope, item))
      .toThrow(expect.objectContaining({ code: 'TERMS_NOT_ALLOWED' }));
  });

  it('compares terms by content', () => {
    expect(sameTerms({ minutes: 15 }, { minutes: 15 })).toBe(true);
    expect(sameTerms({ minutes: 15 }, { minutes: 16 })).toBe(false);
    expect(sameTerms({ until: 'end_of_day' }, { minutes: 15 })).toBe(false);
  });
});
