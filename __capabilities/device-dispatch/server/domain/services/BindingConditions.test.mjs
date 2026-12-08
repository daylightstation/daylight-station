import { describe, it, expect } from 'vitest';
import { parseWhen, matches, inWindow, localClock } from './BindingConditions.mjs';

const at = (hhmm, extra = {}) => {
  const [h, m] = hhmm.split(':').map(Number);
  return { minuteOfDay: h * 60 + m, weekday: 2, userId: 'user_1', ...extra };
};

describe('BindingConditions.parseWhen', () => {
  it('parses every condition', () => {
    const when = parseWhen({ users: ['user_1', 'user_3'], time: '06:00-23:00', days: ['mon', 'Tuesday'], target_state: 'playing' });
    expect(when).toEqual({ users: ['user_1', 'user_3'], time: { from: 360, to: 1380 }, days: [1, 2], targetStates: ['playing'] });
    expect(Object.isFrozen(when)).toBe(true);
  });

  it('takes a single user and a list of target states', () => {
    expect(parseWhen({ users: 'user_3', target_state: ['idle', 'off'] })).toEqual({ users: ['user_3'], targetStates: ['idle', 'off'] });
  });

  it('allows 24:00 as the end of a window', () => {
    expect(parseWhen({ time: '18:00-24:00' }).time).toEqual({ from: 1080, to: 1440 });
  });

  it.each([
    ['not a map', 'evenings'],
    ['empty', {}],
    ['unknown key', { hours: '06:00-07:00' }],
    ['typo of a key', { user: ['user_1'] }],
    ['bad time', { time: '6-7' }],
    ['equal times', { time: '06:00-06:00' }],
    ['24:00 as a start', { time: '24:00-06:00' }],
    ['bad day', { days: ['funday'] }],
    ['empty days', { days: [] }],
    ['bad target state', { target_state: 'paused' }],
    ['empty user', { users: [''] }],
  ])('refuses %s', (_name, raw) => {
    expect(() => parseWhen(raw, 'tag 04a1')).toThrow(expect.objectContaining({ code: 'INVALID_WHEN' }));
  });
});

describe('BindingConditions.matches', () => {
  it('an absent condition always holds', () => {
    expect(matches(null, {})).toBe(true);
    expect(matches(undefined, at('03:00'))).toBe(true);
  });

  it('users: the actor must be listed, and a tap with no actor fails', () => {
    const when = parseWhen({ users: ['user_3'] });
    expect(matches(when, at('12:00', { userId: 'user_3' }))).toBe(true);
    expect(matches(when, at('12:00', { userId: 'user_1' }))).toBe(false);
    expect(matches(when, at('12:00', { userId: null }))).toBe(false);
  });

  it('time: a day window, start inclusive and end exclusive', () => {
    const when = parseWhen({ time: '06:00-23:00' });
    expect(matches(when, at('06:00'))).toBe(true);
    expect(matches(when, at('22:59'))).toBe(true);
    expect(matches(when, at('23:00'))).toBe(false);
    expect(matches(when, at('05:59'))).toBe(false);
  });

  it('time: an overnight window', () => {
    const when = parseWhen({ time: '22:00-06:00' });
    expect(matches(when, at('22:00'))).toBe(true);
    expect(matches(when, at('23:59'))).toBe(true);
    expect(matches(when, at('00:00'))).toBe(true);
    expect(matches(when, at('05:59'))).toBe(true);
    expect(matches(when, at('06:00'))).toBe(false);
    expect(matches(when, at('12:00'))).toBe(false);
  });

  it('time: an unknown clock fails', () => {
    expect(inWindow({ from: 0, to: 60 }, undefined)).toBe(false);
  });

  it('days', () => {
    const when = parseWhen({ days: ['sat', 'sun'] });
    expect(matches(when, at('10:00', { weekday: 0 }))).toBe(true);
    expect(matches(when, at('10:00', { weekday: 6 }))).toBe(true);
    expect(matches(when, at('10:00', { weekday: 3 }))).toBe(false);
  });

  it('target_state is read only when named, and unknown fails', () => {
    let reads = 0;
    const targetState = () => { reads += 1; return 'playing'; };
    expect(matches(parseWhen({ users: ['user_1'] }), at('10:00', { targetState }))).toBe(true);
    expect(reads).toBe(0);
    expect(matches(parseWhen({ target_state: 'playing' }), at('10:00', { targetState }))).toBe(true);
    expect(reads).toBe(1);
    expect(matches(parseWhen({ target_state: ['idle', 'off'] }), at('10:00', { targetState }))).toBe(false);
    expect(matches(parseWhen({ target_state: 'off' }), at('10:00', { targetState: () => null }))).toBe(false);
    expect(matches(parseWhen({ target_state: 'off' }), at('10:00'))).toBe(false);
  });

  it('every condition must hold', () => {
    const when = parseWhen({ users: ['user_3'], time: '06:00-20:00', days: ['tue'] });
    expect(matches(when, at('07:00', { userId: 'user_3', weekday: 2 }))).toBe(true);
    expect(matches(when, at('21:00', { userId: 'user_3', weekday: 2 }))).toBe(false);
    expect(matches(when, at('07:00', { userId: 'user_3', weekday: 3 }))).toBe(false);
  });
});

describe('BindingConditions.localClock', () => {
  it('reads the wall clock in the timezone', () => {
    // 2026-12-08T02:30:00Z is Monday 18:30 in Los Angeles and Tuesday 02:30 in UTC.
    const ms = Date.parse('2026-12-08T02:30:00Z');
    expect(localClock(ms, 'America/Los_Angeles')).toEqual({ minuteOfDay: 18 * 60 + 30, weekday: 1 });
    expect(localClock(ms, 'UTC')).toEqual({ minuteOfDay: 2 * 60 + 30, weekday: 2 });
  });

  it('midnight is minute 0', () => {
    expect(localClock(Date.parse('2026-12-08T00:00:00Z'), 'UTC').minuteOfDay).toBe(0);
  });

  it('an unknown timezone falls back to the process clock without throwing', () => {
    expect(() => localClock(Date.now(), 'Not/AZone')).not.toThrow();
  });
});
