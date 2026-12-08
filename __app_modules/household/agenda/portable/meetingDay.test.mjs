import { describe, it, expect } from 'vitest';
import { meetingDayChange, moveProgramDates, programCalendar } from './meetingDay.mjs';
import { applyCommand } from './programCommands.mjs';
import { validateProgram } from '../server/domain/programContract.mjs';

const calendarOn = (day) => ({ frequency: 'weekly', timezone: 'America/Los_Angeles', meeting_day: day, rollover: '03:00' });
// Thu Dec 10 2026, 20:00 in Los Angeles.
const thursdayEvening = new Date('2026-12-11T04:00:00Z');

describe('meetingDayChange', () => {
  it('moves a Monday series to the Sunday before: the nearest upcoming Sunday', () => {
    const change = meetingDayChange({ now: thursdayEvening, calendar: calendarOn('monday'), meetingDay: 'sunday' });
    expect(change).toMatchObject({ from: '2026-12-14', first: '2026-12-13', shift: -1, tonight: false, unchanged: false });
  });

  it('moves a Sunday series to the Monday after', () => {
    const change = meetingDayChange({ now: thursdayEvening, calendar: calendarOn('sunday'), meetingDay: 'monday' });
    expect(change).toMatchObject({ from: '2026-12-13', first: '2026-12-14', shift: 1 });
  });

  it('never moves the next meeting into the past', () => {
    // Sat Dec 12: the Friday before Mon Dec 14 has passed, so the next Friday is Dec 18.
    const now = new Date('2026-12-12T20:00:00Z');
    const change = meetingDayChange({ now, calendar: calendarOn('monday'), meetingDay: 'friday' });
    expect(change).toMatchObject({ from: '2026-12-14', first: '2026-12-18', shift: 4 });
  });

  it('counts a skipped current meeting as the first one that moves', () => {
    const occurrences = { '2026-12-14': { skipped: true } };
    const change = meetingDayChange({
      now: thursdayEvening, calendar: calendarOn('monday'), occurrences, meetingDay: 'sunday',
    });
    expect(change).toMatchObject({ from: '2026-12-14', first: '2026-12-13', shift: -1 });
    expect(change.current.date).toBe('2026-12-21');
  });

  it('is tonight while the meeting is held, and until rollover', () => {
    const evening = new Date('2026-12-15T03:00:00Z'); // Mon Dec 14, 19:00
    const lateNight = new Date('2026-12-15T09:00:00Z'); // Tue Dec 15, 01:00
    for (const now of [evening, lateNight]) {
      expect(meetingDayChange({ now, calendar: calendarOn('monday'), meetingDay: 'sunday' }).tonight).toBe(true);
    }
  });

  it('puts the new first meeting after the last held one', () => {
    // Sun Dec 13, 20:00: Mon Dec 14 was held early, on Sat Dec 12.
    const now = new Date('2026-12-14T04:00:00Z');
    const occurrences = { '2026-12-14': { held_on: '2026-12-12' } };
    const args = { now, calendar: calendarOn('monday'), occurrences, meetingDay: 'sunday' };
    expect(meetingDayChange({ ...args, lastHeld: '2026-12-14' })).toMatchObject({
      from: '2026-12-21', first: '2026-12-20', shift: -1, tooFar: false,
    });
    // Without it, tonight's date would land before the held meeting.
    expect(meetingDayChange(args)).toMatchObject({ first: '2026-12-13', tooFar: true });
  });

  it('marks a shift of more than six days as too far', () => {
    // Sat Dec 19: the Dec 14 meeting is held on Sun Dec 20.
    const now = new Date('2026-12-19T20:00:00Z');
    const occurrences = { '2026-12-14': { held_on: '2026-12-20' } };
    const change = meetingDayChange({ now, calendar: calendarOn('monday'), occurrences, meetingDay: 'friday' });
    expect(change).toMatchObject({ from: '2026-12-14', first: '2026-12-25', shift: 11, tooFar: true });
  });

  it('marks the same day as unchanged and refuses an unknown day', () => {
    expect(meetingDayChange({ now: thursdayEvening, calendar: calendarOn('monday'), meetingDay: 'monday' }).unchanged)
      .toBe(true);
    expect(() => meetingDayChange({ now: thursdayEvening, calendar: calendarOn('monday'), meetingDay: 'someday' }))
      .toThrow(expect.objectContaining({ code: 'invalid_request' }));
  });
});

// Meets on Mondays; Dec 7 has been held, Dec 14 is the current meeting.
const mondayProgram = () => ({
  schema: 'agenda-program/v1',
  household_id: 'home',
  series_id: 'weekly',
  revision: 3,
  people: [
    { id: 'p1', person: { kind: 'user', id: 'reader-a' }, away: ['2026-11-30', '2026-12-14', '2026-12-28'] },
    { id: 'g1', person: { kind: 'guest', id: 'visitor-b' }, on: ['2026-12-07', '2026-12-21'] },
  ],
  sections: [{ uid: 'main', rows: ['a', 'b', 'c', 'd', 'e'] }],
  rows: {
    a: {
      title: 'Song',
      item: {},
      rule: { kind: 'pick', when_empty: 'hold' },
      span: { from: '2026-11-02', until: null },
      off: ['2026-11-30', '2026-12-21'],
      cells: { '2026-12-07': { input: 'x:past' }, '2026-12-14': { input: 'x:1' }, '2026-12-28': { input: 'x:2' } },
    },
    b: { title: 'Two weeks', item: {}, rule: { kind: 'repeat' }, span: { from: '2026-12-21', until: '2026-12-27' } },
    c: { title: 'Once', item: {}, rule: { kind: 'repeat' }, on: ['2026-12-14'] },
    d: { title: 'Ending', item: {}, rule: { kind: 'repeat' }, span: { from: '2026-11-02', until: null }, off_from: '2026-12-28' },
    e: { title: 'Ended', item: {}, rule: { kind: 'repeat' }, span: { from: '2026-11-02', until: '2026-12-13' } },
  },
  occurrences: {
    '2026-12-07': { note: 'past' },
    '2026-12-14': { note: 'bring snacks' },
    '2026-12-21': { skipped: true },
    '2026-12-28': { held_on: '2026-12-29' },
    '2027-01-04': { held_on: '2027-01-03' },
  },
});

describe('moveProgramDates', () => {
  it('moves every future date of a Monday program to the Sunday before', () => {
    const { program, dateMap } = moveProgramDates(mondayProgram(), { from: '2026-12-14', shift: -1, oldDay: 'monday' });
    expect(validateProgram(program).valid).toBe(true);
    expect(program.people[0].away).toEqual(['2026-11-30', '2026-12-13', '2026-12-27']);
    expect(program.people[1].on).toEqual(['2026-12-07', '2026-12-20']);
    expect(program.rows.a.cells).toEqual({
      '2026-12-07': { input: 'x:past' }, '2026-12-13': { input: 'x:1' }, '2026-12-27': { input: 'x:2' },
    });
    expect(program.rows.a.off).toEqual(['2026-11-30', '2026-12-20']);
    expect(program.rows.a.span).toEqual({ from: '2026-11-02', until: null });
    expect(program.rows.b.span).toEqual({ from: '2026-12-20', until: '2026-12-20' });
    expect(program.rows.c.on).toEqual(['2026-12-13']);
    expect(program.rows.d.off_from).toBe('2026-12-27');
    // Ended the day before Dec 14: it must not reach Sun Dec 13.
    expect(program.rows.e.span.until).toBe('2026-12-12');
    expect(program.occurrences).toEqual({
      '2026-12-07': { note: 'past' },
      '2026-12-13': { note: 'bring snacks' },
      '2026-12-20': { skipped: true },
      '2026-12-27': { held_on: '2026-12-29' },
      '2027-01-03': {},
    });
    expect(dateMap).toMatchObject({ '2026-12-14': '2026-12-13', '2026-12-28': '2026-12-27', '2027-01-04': '2027-01-03' });
    expect(dateMap).not.toHaveProperty('2026-12-07');
    expect(dateMap).not.toHaveProperty('2026-11-30');
  });

  it('moves a Sunday program to the Monday after', () => {
    const sunday = {
      ...mondayProgram(),
      people: [{ id: 'g1', person: { kind: 'guest', id: 'visitor-b' }, on: ['2026-12-06', '2026-12-20'] }],
      sections: [{ uid: 'main', rows: ['a', 'b', 'c'] }],
      rows: {
        a: {
          title: 'Song', item: {}, rule: { kind: 'pick', when_empty: 'hold' },
          span: { from: '2026-11-01', until: '2026-12-19' },
          off: ['2026-12-13'],
          cells: { '2026-12-06': { input: 'x:past' }, '2026-12-13': { input: 'x:1' } },
        },
        b: { title: 'Later', item: {}, rule: { kind: 'repeat' }, span: { from: '2026-12-20', until: null }, off_from: '2027-01-03' },
        c: { title: 'Once', item: {}, rule: { kind: 'repeat' }, on: ['2026-12-27'] },
      },
      occurrences: { '2026-12-06': { skipped: true }, '2026-12-20': { note: 'party', held_on: '2026-12-26' } },
    };
    const { program } = moveProgramDates(sunday, { from: '2026-12-13', shift: 1, oldDay: 'sunday' });
    expect(validateProgram(program).valid).toBe(true);
    expect(program.people[0].on).toEqual(['2026-12-06', '2026-12-21']);
    expect(program.rows.a.span).toEqual({ from: '2026-11-01', until: '2026-12-14' });
    expect(program.rows.a.off).toEqual(['2026-12-14']);
    expect(program.rows.a.cells).toEqual({ '2026-12-06': { input: 'x:past' }, '2026-12-14': { input: 'x:1' } });
    expect(program.rows.b).toMatchObject({ span: { from: '2026-12-21', until: null }, off_from: '2027-01-04' });
    expect(program.rows.c.on).toEqual(['2026-12-28']);
    expect(program.occurrences).toEqual({
      '2026-12-06': { skipped: true },
      '2026-12-21': { note: 'party', held_on: '2026-12-26' },
    });
  });

  it('moves a held_on day that would leave its week along with the meeting', () => {
    const program = { ...mondayProgram(), occurrences: { '2026-12-14': { held_on: '2026-12-08' } } };
    const moved = moveProgramDates(program, { from: '2026-12-14', shift: 4, oldDay: 'monday' });
    expect(moved.program.occurrences).toEqual({ '2026-12-18': { held_on: '2026-12-12' } });
  });

  it('never changes its input', () => {
    const program = mondayProgram();
    const copy = structuredClone(program);
    moveProgramDates(program, { from: '2026-12-14', shift: -1, oldDay: 'monday' });
    expect(program).toEqual(copy);
  });
});

describe('programCalendar', () => {
  it('reads the day a program was moved to before its series was written', () => {
    const calendar = calendarOn('monday');
    expect(programCalendar(calendar, {})).toBe(calendar);
    const moved = { meeting_day: { day: 'sunday', since: '2026-12-13' } };
    expect(programCalendar(calendar, moved)).toEqual({ ...calendar, meeting_day: 'sunday', since: '2026-12-13' });
    const settled = { ...calendar, meeting_day: 'sunday', since: '2026-12-13' };
    expect(programCalendar(settled, moved)).toBe(settled);
  });
});

describe('commands after a change of meeting day', () => {
  const sunday = calendarOn('sunday');
  const context = { currentDate: '2026-12-13', calendar: sunday };

  it('refuses a date that is no longer a meeting', () => {
    const program = mondayProgram();
    const command = { op_id: 'op-1', type: 'set-cell', row: 'a', date: '2026-12-14', value: { input: 'x:3' } };
    expect(() => applyCommand(program, command, context)).toThrow(expect.objectContaining({ code: 'not_a_meeting_date' }));
    const onSunday = { ...command, date: '2026-12-20' };
    expect(applyCommand(program, onSunday, context).program.rows.a.cells['2026-12-20']).toEqual({ input: 'x:3' });
  });

  it('refuses who\'s-here changes for such a date', () => {
    const program = mondayProgram();
    const away = { op_id: 'op-2', type: 'set-away', person: { kind: 'user', id: 'reader-a' }, date: '2026-12-21', away: true };
    expect(() => applyCommand(program, away, context)).toThrow(expect.objectContaining({ code: 'not_a_meeting_date' }));
    expect(applyCommand(program, { ...away, date: '2026-12-20' }, context).program.people[0].away)
      .toContain('2026-12-20');
    const notComing = { op_id: 'op-3', type: 'remove-person', person: { kind: 'guest', id: 'visitor-b' }, date: '2026-12-21' };
    expect(() => applyCommand(program, notComing, context))
      .toThrow(expect.objectContaining({ code: 'not_a_meeting_date' }));
  });

  it('refuses a restore whose people name such a date', () => {
    const program = mondayProgram();
    const restore = {
      op_id: 'u-3',
      type: 'restore',
      presence: [{ person: { kind: 'user', id: 'reader-a' }, id: 'p1', date: '2026-12-28', list: 'away', member: false }],
    };
    expect(() => applyCommand(program, restore, context)).toThrow(expect.objectContaining({ code: 'not_a_meeting_date' }));
  });

  it('refuses a restore whose paths or checkboxes name such a date', () => {
    const program = mondayProgram();
    const byPath = { op_id: 'u-1', type: 'restore', path: ['rows', 'a', 'cells', '2026-12-21'], value: { input: 'x' } };
    expect(() => applyCommand(program, byPath, context)).toThrow(expect.objectContaining({ code: 'not_a_meeting_date' }));
    const byMembership = {
      op_id: 'u-2', type: 'restore', memberships: [{ row: 'a', date: '2026-12-21', list: 'off', member: true }],
    };
    expect(() => applyCommand(program, byMembership, context))
      .toThrow(expect.objectContaining({ code: 'not_a_meeting_date' }));
  });
});
