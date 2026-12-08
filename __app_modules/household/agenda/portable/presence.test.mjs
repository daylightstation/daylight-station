import { describe, it, expect } from 'vitest';
import { rowState, standingPeople, personPresent } from './presence.mjs';

const row = (extra) => ({ span: { from: '2026-01-04', until: null }, ...extra });

describe('rowState', () => {
  it('is on inside its span', () => expect(rowState(row(), '2026-01-11')).toBe('on'));
  it('is on at both ends of a closed span', () => {
    const closed = row({ span: { from: '2026-01-04', until: '2026-01-11' } });
    expect(rowState(closed, '2026-01-04')).toBe('on');
    expect(rowState(closed, '2026-01-11')).toBe('on');
  });
  it('is absent before its span and after it ends', () => {
    expect(rowState(row(), '2025-12-28')).toBe('absent');
    expect(rowState(row({ span: { from: '2026-01-04', until: '2026-01-11' } }), '2026-01-18')).toBe('absent');
  });
  it('is off for one date', () => expect(rowState(row({ off: ['2026-01-11'] }), '2026-01-11')).toBe('off'));
  it('is off from a date on, and stays listed', () => {
    expect(rowState(row({ off_from: '2026-01-11' }), '2026-01-18')).toBe('off');
    expect(rowState(row({ off_from: '2026-01-11' }), '2026-01-04')).toBe('on');
  });
  it('a one-date switch-on beats off_from', () => {
    expect(rowState(row({ off_from: '2026-01-11', on: ['2026-01-18'] }), '2026-01-18')).toBe('on');
  });
  it('a one-date row with no span is on only that date', () => {
    expect(rowState({ on: ['2026-01-18'] }, '2026-01-18')).toBe('on');
    expect(rowState({ on: ['2026-01-18'] }, '2026-01-25')).toBe('absent');
  });
});

describe('people', () => {
  const program = {
    people: [
      { id: 'p1', person: { kind: 'user', id: 'person-1' } },
      { id: 'g', person: { kind: 'guest', id: 'visitor' }, on: ['2026-01-11'] },
      { id: 'p2', person: { kind: 'user', id: 'person-2' } },
    ],
  };
  it('standing people are those with no one-date list, in program order', () => {
    expect(standingPeople(program).map((person) => person.id)).toEqual(['p1', 'p2']);
  });
  it('a one-date guest is present only on that date', () => {
    expect(personPresent(program.people[1], '2026-01-11')).toBe(true);
    expect(personPresent(program.people[1], '2026-01-18')).toBe(false);
    expect(personPresent(program.people[0], '2026-01-18')).toBe(true);
  });
  it('someone always here is absent on a date they are away, and only then', () => {
    const away = { ...program.people[0], away: ['2026-01-18'] };
    expect(personPresent(away, '2026-01-18')).toBe(false);
    expect(personPresent(away, '2026-01-25')).toBe(true);
    expect(standingPeople({ people: [away] })).toEqual([away]);
  });
});
