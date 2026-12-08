import { describe, it, expect } from 'vitest';
import { applyCommand, undoCheck } from './programCommands.mjs';
import { rowState } from './presence.mjs';

const span = { from: '2026-01-04', until: null };
const fixture = () => ({
  schema: 'agenda-program/v1',
  household_id: 'h',
  series_id: 's',
  revision: 3,
  people: [{ id: 'p1', person: { kind: 'user', id: 'person-1' } }],
  sections: [
    { uid: 'main', rows: ['a', 'b'] },
    { uid: 'extra', rows: ['c'] },
  ],
  rows: {
    a: { title: 'A', item: { input: 'src:1' }, rule: { kind: 'repeat' }, span },
    b: {
      title: 'B',
      item: {},
      rule: { kind: 'pick', when_empty: 'hold' },
      span,
      cells: { '2026-01-18': { input: 'src:5' } },
    },
    c: { title: 'C', item: { input: 'src:3' }, rule: { kind: 'repeat' }, span: { from: '2026-01-18', until: null } },
  },
  occurrences: {},
});
// Meets on Sundays: 2026-01-11, 01-18, 01-25.
const calendar = { frequency: 'weekly', timezone: 'UTC', meeting_day: 'sunday', rollover: '03:00' };
const context = { currentDate: '2026-01-11', calendar };
const run = (command, program = fixture()) => applyCommand(program, command, context);
const failure = (command, program) => {
  try {
    run(command, program);
  } catch (error) {
    return error.code;
  }
  return null;
};

describe('cells', () => {
  it('set-cell merges a value into the cell for that date', () => {
    const { program } = run({ type: 'set-cell', row: 'b', date: '2026-01-18', value: { action: 'Play' } });
    expect(program.rows.b.cells['2026-01-18']).toEqual({ input: 'src:5', action: 'Play' });
    const fresh = run({ type: 'set-cell', row: 'a', date: '2026-01-11', value: { input: 'src:9' } });
    expect(fresh.program.rows.a.cells).toEqual({ '2026-01-11': { input: 'src:9' } });
  });
  it('clear-cell deletes the cell', () => {
    const { program } = run({ type: 'clear-cell', row: 'b', date: '2026-01-18' });
    expect(program.rows.b.cells).toBeUndefined();
  });
  it('set-cell-on unchecks one date and checks it again', () => {
    const off = run({ type: 'set-cell-on', row: 'a', date: '2026-01-18', on: false });
    expect(off.program.rows.a.off).toEqual(['2026-01-18']);
    expect(rowState(off.program.rows.a, '2026-01-18')).toBe('off');
    const back = run({ type: 'set-cell-on', row: 'a', date: '2026-01-18', on: true }, off.program);
    expect(back.program.rows.a).toEqual(fixture().rows.a);
  });
  it('set-cell-on checks one date of a row that is off from a date on', () => {
    const offFrom = run({ type: 'set-row-on', row: 'a', date: '2026-01-11', on: false });
    const { program } = run({ type: 'set-cell-on', row: 'a', date: '2026-01-25', on: true }, offFrom.program);
    expect(program.rows.a.on).toEqual(['2026-01-25']);
    expect(rowState(program.rows.a, '2026-01-25')).toBe('on');
    expect(rowState(program.rows.a, '2026-01-18')).toBe('off');
  });
  it('swap-cells exchanges two rows on one date', () => {
    const swapped = run({ type: 'swap-cells', first: 'a', second: 'b', date: '2026-01-18' });
    expect(swapped.program.rows.a.cells['2026-01-18']).toEqual({ input: 'src:5' });
    expect(swapped.program.rows.b.cells).toBeUndefined();
    const values = { a: { input: 'src:5' }, b: { input: 'src:1' } };
    const given = run({ type: 'swap-cells', first: 'a', second: 'b', date: '2026-01-25', values });
    expect(given.program.rows.a.cells['2026-01-25']).toEqual({ input: 'src:5' });
    expect(given.program.rows.b.cells['2026-01-25']).toEqual({ input: 'src:1' });
  });
});

describe('rows', () => {
  it('set-row-on turns a row off from a date and back on', () => {
    const off = run({ type: 'set-row-on', row: 'a', date: '2026-01-11', on: false });
    expect(off.program.rows.a.off_from).toBe('2026-01-11');
    const on = run({ type: 'set-row-on', row: 'a', date: '2026-01-11', on: true }, off.program);
    expect(on.program.rows.a.off_from).toBeUndefined();
  });
  it('add-row starts a row from a date, before another row', () => {
    const row = { title: 'D', item: { input: 'src:4' }, rule: { kind: 'repeat' } };
    const { program } = run({ type: 'add-row', rowId: 'd', row, section: 'main', before: 'b', date: '2026-01-18' });
    expect(program.rows.d.span).toEqual({ from: '2026-01-18', until: null });
    expect(program.sections[0].rows).toEqual(['a', 'd', 'b']);
  });
  it('add-row for one date only, at the end of a section', () => {
    const row = { title: 'D', item: { input: 'src:4' } };
    const { program } = run({ type: 'add-row', rowId: 'd', row, section: 'extra', date: '2026-01-18', once: true });
    const expected = { title: 'D', item: { input: 'src:4' }, rule: { kind: 'repeat' }, on: ['2026-01-18'] };
    expect(program.rows.d).toEqual(expected);
    expect(program.sections[1].rows).toEqual(['c', 'd']);
  });
  it('add-row refuses an existing id or an unknown section', () => {
    const row = { title: 'D', item: {} };
    expect(failure({ type: 'add-row', rowId: 'a', row, section: 'main', date: '2026-01-18' })).toBe('invalid_command');
    const nowhere = { type: 'add-row', rowId: 'd', row, section: 'nowhere', date: '2026-01-18' };
    expect(failure(nowhere)).toBe('invalid_command');
  });
  it('add-person brings someone for one date, outside any rotation', () => {
    const person = { kind: 'guest', id: 'visitor-1' };
    const { program, before } = run({ type: 'add-person', id: 'g1', person, date: '2026-01-18' });
    expect(program.people).toEqual([
      { id: 'p1', person: { kind: 'user', id: 'person-1' } },
      { id: 'g1', person, on: ['2026-01-18'] },
    ]);
    expect(before).toEqual({
      presence: [{ person, id: 'g1', date: '2026-01-18', list: 'on', member: false }],
    });
  });
  it('add-person adds the date to someone already here for other dates', () => {
    const person = { kind: 'guest', id: 'visitor-1' };
    const once = run({ type: 'add-person', id: 'g1', person, date: '2026-01-18' }).program;
    const twice = run({ type: 'add-person', id: 'g2', person, date: '2026-01-25' }, once).program;
    expect(twice.people[1]).toEqual({ id: 'g1', person, on: ['2026-01-18', '2026-01-25'] });
  });
  it('add-person refuses someone always here, a used id, a passed date', () => {
    const standing = { type: 'add-person', id: 'g1', person: { kind: 'user', id: 'person-1' }, date: '2026-01-18' };
    expect(failure(standing)).toBe('invalid_command');
    const usedId = { type: 'add-person', id: 'p1', person: { kind: 'guest', id: 'x' }, date: '2026-01-18' };
    expect(failure(usedId)).toBe('invalid_command');
    const passed = { type: 'add-person', id: 'g1', person: { kind: 'guest', id: 'x' }, date: '2026-01-04' };
    expect(failure(passed)).not.toBeNull();
  });
  it('remove-person takes one date from someone here for dates only, and drops them with none left', () => {
    const person = { kind: 'guest', id: 'visitor-1' };
    const once = run({ type: 'add-person', id: 'g1', person, date: '2026-01-18' }).program;
    const twice = run({ type: 'add-person', id: 'g1', person, date: '2026-01-25' }, once).program;
    const fewer = run({ type: 'remove-person', person, date: '2026-01-18' }, twice).program;
    expect(fewer.people[1]).toEqual({ id: 'g1', person, on: ['2026-01-25'] });
    const done = run({ type: 'remove-person', person, date: '2026-01-25' }, fewer);
    expect(done.program.people).toEqual(fixture().people);
    const undone = run({ type: 'restore', ...done.before }, done.program);
    expect(undone.program.people).toEqual(fewer.people);
  });
  it('remove-person refuses someone always here, and a date they are not here for', () => {
    expect(failure({ type: 'remove-person', person: { kind: 'user', id: 'person-1' }, date: '2026-01-18' }))
      .toBe('invalid_command');
    const person = { kind: 'guest', id: 'visitor-1' };
    const once = run({ type: 'add-person', id: 'g1', person, date: '2026-01-18' }).program;
    expect(failure({ type: 'remove-person', person, date: '2026-01-25' }, once)).toBe('invalid_command');
  });
  it('set-away marks someone always here away for one date, and back', () => {
    const person = { kind: 'user', id: 'person-1' };
    const away = run({ type: 'set-away', person, date: '2026-01-25', away: true });
    const both = run({ type: 'set-away', person, date: '2026-01-18', away: true }, away.program).program;
    expect(both.people[0].away).toEqual(['2026-01-18', '2026-01-25']);
    const back = run({ type: 'set-away', person, date: '2026-01-25', away: false }, both).program;
    expect(back.people[0].away).toEqual(['2026-01-18']);
    const home = run({ type: 'set-away', person, date: '2026-01-18', away: false }, back).program;
    expect(home.people).toEqual(fixture().people);
    expect(away.dates).toBeNull();
  });
  it('set-away refuses a one-date guest, someone unknown, a passed date, a missing flag', () => {
    const guest = { kind: 'guest', id: 'visitor-1' };
    const once = run({ type: 'add-person', id: 'g1', person: guest, date: '2026-01-18' }).program;
    expect(failure({ type: 'set-away', person: guest, date: '2026-01-18', away: true }, once)).toBe('invalid_command');
    const stranger = { kind: 'user', id: 'nobody' };
    expect(failure({ type: 'set-away', person: stranger, date: '2026-01-18', away: true })).toBe('invalid_command');
    const user = { kind: 'user', id: 'person-1' };
    expect(failure({ type: 'set-away', person: user, date: '2026-01-04', away: true })).toBe('held_occurrence');
    expect(failure({ type: 'set-away', person: user, date: '2026-01-18' })).toBe('invalid_command');
  });
  it('remove-person drops a leaving guest from rows that chose them, and undo puts them back', () => {
    const person = { kind: 'guest', id: 'visitor-1' };
    const start = run({ type: 'add-person', id: 'g1', person, date: '2026-01-18' }).program;
    start.rows.a.setup = {
      schema: 'agenda-activity-setup/v1', action: 'open', consumer: { id: 'game', version: 1 }, settings: {},
      participants: { mode: 'explicit', ids: ['p1', 'g1'] },
    };
    const done = run({ type: 'remove-person', person, date: '2026-01-18' }, start);
    expect(done.program.rows.a.setup.participants.ids).toEqual(['p1']);
    const undone = run({ type: 'restore', ...done.before }, done.program);
    expect(undone.program).toEqual(start);
  });
  it('remove-person keeps a guest among chosen players while they still have other dates', () => {
    const person = { kind: 'guest', id: 'visitor-1' };
    const once = run({ type: 'add-person', id: 'g1', person, date: '2026-01-18' }).program;
    const twice = run({ type: 'add-person', id: 'g1', person, date: '2026-01-25' }, once).program;
    twice.rows.a.setup = {
      schema: 'agenda-activity-setup/v1', action: 'open', consumer: { id: 'game', version: 1 }, settings: {},
      participants: { mode: 'explicit', ids: ['g1'] },
    };
    const done = run({ type: 'remove-person', person, date: '2026-01-18' }, twice).program;
    expect(done.rows.a.setup.participants.ids).toEqual(['g1']);
  });
  it('delete-row ends a row that has played before the date', () => {
    const { program } = run({ type: 'delete-row', row: 'a', date: '2026-01-18' });
    expect(program.rows.a.span.until).toBe('2026-01-17');
    expect(rowState(program.rows.a, '2026-01-11')).toBe('on');
    expect(rowState(program.rows.a, '2026-01-18')).toBe('absent');
    expect(program.sections[0].rows).toContain('a');
  });
  it('delete-row removes a row that never played', () => {
    const { program } = run({ type: 'delete-row', row: 'c', date: '2026-01-18' });
    expect(program.rows.c).toBeUndefined();
    expect(program.sections[1].rows).toEqual([]);
  });
  it('update-row changes the row settings and deletes a field set to null', () => {
    const withLabel = fixture();
    withLabel.rows.a.label = 'Old';
    const changes = { title: 'A2', label: null, rule: { kind: 'rotate', values: ['x:1', 'x:2'] } };
    const { program } = run({ type: 'update-row', row: 'a', changes }, withLabel);
    expect(program.rows.a).toMatchObject({ title: 'A2', rule: { kind: 'rotate', values: ['x:1', 'x:2'] } });
    expect(program.rows.a.label).toBeUndefined();
  });
  it('update-row refuses a field it does not own', () => {
    const command = { type: 'update-row', row: 'a', changes: { span: { from: '2020-01-05' } } };
    expect(failure(command)).toBe('invalid_command');
  });
  it('move-row reorders within and across sections', () => {
    const within = run({ type: 'move-row', row: 'b', section: 'main', before: 'a' });
    expect(within.program.sections[0].rows).toEqual(['b', 'a']);
    const across = run({ type: 'move-row', row: 'a', section: 'extra' });
    expect(across.program.sections.map((section) => section.rows)).toEqual([['b'], ['c', 'a']]);
  });
});

describe('occurrences', () => {
  it('skip-occurrence marks and unmarks a date', () => {
    const skipped = run({ type: 'skip-occurrence', date: '2026-01-18', skipped: true });
    expect(skipped.program.occurrences['2026-01-18']).toEqual({ skipped: true });
    const back = run({ type: 'skip-occurrence', date: '2026-01-18', skipped: false }, skipped.program);
    expect(back.program.occurrences).toEqual({});
  });
  it('move-occurrence keeps the meeting between the one before and the one after', () => {
    for (const heldOn of ['2026-01-11', '2026-01-25', '2026-01-30']) {
      const command = { type: 'move-occurrence', date: '2026-01-18', held_on: heldOn };
      expect(() => run(command)).toThrow(expect.objectContaining({
        code: 'invalid_command',
        message: 'A meeting can move only to a day after the one before it and before the one after it',
      }));
    }
    expect(run({ type: 'move-occurrence', date: '2026-01-18', held_on: '2026-01-12' }).program.occurrences)
      .toEqual({ '2026-01-18': { held_on: '2026-01-12' } });
  });
  it('move-occurrence sets and clears held_on', () => {
    const moved = run({ type: 'move-occurrence', date: '2026-01-18', held_on: '2026-01-19' });
    expect(moved.program.occurrences['2026-01-18']).toEqual({ held_on: '2026-01-19' });
    const back = run({ type: 'move-occurrence', date: '2026-01-18', held_on: null }, moved.program);
    expect(back.program.occurrences).toEqual({});
  });
  it('set-note sets and clears a note', () => {
    const noted = run({ type: 'set-note', date: '2026-01-18', note: 'Visitors' });
    expect(noted.program.occurrences['2026-01-18']).toEqual({ note: 'Visitors' });
    expect(noted.dates).toEqual(['2026-01-18']);
    const back = run({ type: 'set-note', date: '2026-01-18', note: '' }, noted.program);
    expect(back.program.occurrences).toEqual({});
  });
});

describe('every command', () => {
  const commands = [
    { type: 'set-cell', row: 'a', date: '2026-01-11', value: { input: 'src:9' } },
    { type: 'set-cell', row: 'b', date: '2026-01-18', value: { input: 'src:6', carry: true } },
    { type: 'clear-cell', row: 'b', date: '2026-01-18' },
    { type: 'set-cell-on', row: 'a', date: '2026-01-18', on: false },
    { type: 'set-row-on', row: 'a', date: '2026-01-11', on: false },
    { type: 'add-row', rowId: 'd', row: { title: 'D', item: {} }, section: 'main', date: '2026-01-18' },
    { type: 'delete-row', row: 'a', date: '2026-01-18' },
    { type: 'delete-row', row: 'c', date: '2026-01-18' },
    { type: 'update-row', row: 'a', changes: { title: 'A2', setup: null } },
    { type: 'move-row', row: 'a', section: 'extra', before: 'c' },
    { type: 'swap-cells', first: 'a', second: 'b', date: '2026-01-18' },
    { type: 'skip-occurrence', date: '2026-01-18', skipped: true },
    { type: 'move-occurrence', date: '2026-01-18', held_on: '2026-01-19' },
    { type: 'set-note', date: '2026-01-18', note: 'Visitors' },
    { type: 'set-away', person: { kind: 'user', id: 'person-1' }, date: '2026-01-18', away: true },
  ];

  for (const command of commands) {
    it(`${command.type} never mutates its input, and before undoes after`, () => {
      const start = fixture();
      const clone = structuredClone(start);
      const done = run(command, start);
      expect(start).toEqual(clone);
      expect(done.program).not.toEqual(start);
      const undone = run({ type: 'restore', ...done.before }, done.program);
      expect(undone.program).toEqual(start);
      const redone = run({ type: 'restore', ...done.after }, undone.program);
      expect(redone.program).toEqual(done.program);
    });
  }

  it('before undoes after (single path)', () => {
    const start = fixture();
    const done = applyCommand(start, { type: 'set-cell', row: 'a', date: '2026-01-11', value: { input: 'src:9' } },
      { currentDate: '2026-01-04' });
    expect(done.before.path).toEqual(['rows', 'a', 'cells', '2026-01-11']);
    const undone = applyCommand(done.program, { type: 'restore', ...done.before }, { currentDate: '2026-01-04' });
    expect(undone.program).toEqual(start);
  });
});

describe('refusals', () => {
  it('refuses a held date', () => {
    const past = { type: 'set-cell', row: 'a', date: '2026-01-04', value: { input: 'src:9' } };
    expect(failure(past)).toBe('held_occurrence');
    expect(failure({ type: 'skip-occurrence', date: '2026-01-04', skipped: true })).toBe('held_occurrence');
    expect(failure({ type: 'restore', path: ['rows', 'a', 'cells', '2026-01-04'], value: { input: 'x' } }))
      .toBe('held_occurrence');
  });
  it('refuses an unknown row', () => {
    expect(failure({ type: 'set-cell', row: 'ghost', date: '2026-01-18', value: { input: 'x' } })).toBe('unknown_row');
    expect(failure({ type: 'swap-cells', first: 'a', second: 'ghost', date: '2026-01-18' })).toBe('unknown_row');
  });
  it('refuses an unknown type, a malformed date and a missing value', () => {
    expect(failure({ type: 'magic' })).toBe('invalid_command');
    expect(failure({ type: 'set-cell', row: 'a', date: 'soon', value: { input: 'x' } })).toBe('invalid_command');
    expect(failure({ type: 'set-cell', row: 'a', date: '2026-01-18' })).toBe('invalid_command');
    expect(failure({ type: 'set-cell', row: 'a', date: '2026-01-18', value: { uid: 'x' } })).toBe('invalid_command');
  });
});

describe('affected dates', () => {
  it('a plain cell on a repeat row affects its date only; anything that can carry forward affects all', () => {
    const plain = { type: 'set-cell', row: 'a', date: '2026-01-18', value: { input: 'x' } };
    expect(run(plain).dates).toEqual(['2026-01-18']);
    expect(run({ type: 'set-cell', row: 'b', date: '2026-01-18', value: { input: 'x' } }).dates).toBeNull();
    const carry = { type: 'set-cell', row: 'a', date: '2026-01-18', value: { input: 'x', carry: true } };
    expect(run(carry).dates).toBeNull();
    expect(run({ type: 'update-row', row: 'a', changes: { title: 'T' } }).dates).toBeNull();
  });
  it('a checkbox on one date of a rule row affects every later date', () => {
    expect(run({ type: 'set-cell-on', row: 'b', date: '2026-01-18', on: false }).dates).toBeNull();
    expect(run({ type: 'set-cell-on', row: 'a', date: '2026-01-18', on: false }).dates).toEqual(['2026-01-18']);
  });
});

const addRow = (rowId, section) => ({
  type: 'add-row',
  rowId,
  row: { title: rowId.toUpperCase(), item: {} },
  section,
  date: '2026-01-18',
});

describe('undoing an older structural edit', () => {
  const undo = (program, done) => run({ type: 'restore', ...done.before }, program);
  const rowsOf = (program) => program.sections.map((section) => section.rows);

  it('undoing an added row keeps a later move of another row', () => {
    const added = run(addRow('d', 'main'));
    const moved = run({ type: 'move-row', row: 'a', section: 'extra' }, added.program);
    expect(rowsOf(undo(moved.program, added).program)).toEqual([['b'], ['c', 'a']]);
  });
  it('undoing a removal puts the row back beside its neighbour, keeping later additions', () => {
    const removed = run({ type: 'delete-row', row: 'c', date: '2026-01-18' });
    const added = run(addRow('e', 'extra'), removed.program);
    const restored = undo(added.program, removed).program;
    expect(rowsOf(restored)).toEqual([['a', 'b'], ['c', 'e']]);
    expect(restored.rows.c).toEqual(fixture().rows.c);
  });
  it('undoing a move returns the row to its old place by id', () => {
    const moved = run({ type: 'move-row', row: 'a', section: 'extra' });
    const added = run({ type: 'add-row', rowId: 'e', row: { title: 'E', item: {} }, section: 'main', before: 'b',
      date: '2026-01-18' }, moved.program);
    expect(rowsOf(undo(added.program, moved).program)).toEqual([['a', 'e', 'b'], ['c']]);
  });
  it('records placements by row id, never whole section arrays', () => {
    const moved = run({ type: 'move-row', row: 'a', section: 'extra' });
    expect(JSON.stringify(moved.before)).not.toContain('"sections"');
    expect(moved.before.placements).toEqual([{ row: 'a', section: 'main', prev: null, next: 'b' }]);
  });
});

describe('undoCheck', () => {
  it('is clean when the program still holds what the edit wrote', async () => {
    const done = run({ type: 'set-cell', row: 'a', date: '2026-01-18', value: { input: 'x' } });
    expect(undoCheck(done.program, done.after)).toEqual({ clean: true, structural: false, current: [] });
    const changed = run({ type: 'set-cell', row: 'a', date: '2026-01-18', value: { input: 'y' } }, done.program);
    const check = undoCheck(changed.program, done.after);
    expect(check.clean).toBe(false);
    expect(check.current).toEqual([{ path: ['rows', 'a', 'cells', '2026-01-18'], value: { input: 'y' } }]);
  });
  it('treats a row or its place as structural', async () => {
    const added = run(addRow('d', 'main'));
    const touched = run({ type: 'set-cell', row: 'd', date: '2026-01-18', value: { input: 'x' } }, added.program);
    expect(undoCheck(touched.program, added.after)).toMatchObject({ clean: false, structural: true });
    const moved = run({ type: 'move-row', row: 'd', section: 'extra' }, added.program);
    expect(undoCheck(moved.program, added.after)).toMatchObject({ clean: false, structural: true });
  });
});

describe('undo touches only the date it changed', () => {
  const undo = (program, done) => run({ type: 'restore', ...done.before }, program);

  it('undoing the first cell of a row keeps a later date\'s cell', () => {
    const first = run({ type: 'set-cell', row: 'a', date: '2026-01-18', value: { input: 'x:1' } });
    const second = run({ type: 'set-cell', row: 'a', date: '2026-01-25', value: { input: 'x:2' } }, first.program);
    expect(undoCheck(second.program, first.after).clean).toBe(true);
    const undone = undo(second.program, first).program;
    expect(undone.rows.a.cells).toEqual({ '2026-01-25': { input: 'x:2' } });
  });
  it('undoing the last cell removes the empty cell map', () => {
    const first = run({ type: 'set-cell', row: 'a', date: '2026-01-18', value: { input: 'x:1' } });
    expect(Object.hasOwn(undo(first.program, first).program.rows.a, 'cells')).toBe(false);
  });
  it('undoing one date\'s uncheck leaves another date unchecked', () => {
    const first = run({ type: 'set-cell-on', row: 'a', date: '2026-01-18', on: false });
    const second = run({ type: 'set-cell-on', row: 'a', date: '2026-01-25', on: false }, first.program);
    expect(undoCheck(second.program, first.after).clean).toBe(true);
    const undone = undo(second.program, first).program;
    expect(undone.rows.a.off).toEqual(['2026-01-25']);
  });
  it('an undo of an uncheck sees a later re-check of the same date', () => {
    const first = run({ type: 'set-cell-on', row: 'a', date: '2026-01-18', on: false });
    const second = run({ type: 'set-cell-on', row: 'a', date: '2026-01-18', on: true }, first.program);
    expect(undoCheck(second.program, first.after)).toMatchObject({ clean: false, structural: false });
  });
});

describe('add-row ids', () => {
  it('refuses a row id that is not a plain id', () => {
    for (const rowId of ['../x', 'a b', '-lead', 'x'.repeat(129), '']) {
      expect(() => run(addRow(rowId, 'main'))).toThrow(expect.objectContaining({ code: 'invalid_command' }));
    }
    expect(run(addRow('row_2.b-c', 'main')).program.rows['row_2.b-c']).toBeDefined();
  });
});

describe('undoing one person at a time', () => {
  const user = (n) => ({ kind: 'user', id: `person-${n}` });
  const twoPeople = () => ({
    ...fixture(),
    people: [{ id: 'p1', person: user(1) }, { id: 'p2', person: user(2) }],
  });
  const undo = (done, program) => {
    expect(undoCheck(program, done.after).clean).toBe(true);
    return run({ type: 'restore', ...done.before }, program).program;
  };

  it('undoing one away keeps a later away of someone else', () => {
    const first = run({ type: 'set-away', person: user(1), date: '2026-01-18', away: true }, twoPeople());
    const second = run({ type: 'set-away', person: user(2), date: '2026-01-18', away: true }, first.program);
    const undone = undo(first, second.program);
    expect(undone.people).toEqual([
      { id: 'p1', person: user(1) },
      { id: 'p2', person: user(2), away: ['2026-01-18'] },
    ]);
  });
  it('undoing one away keeps a later away of the same person on another date', () => {
    const first = run({ type: 'set-away', person: user(1), date: '2026-01-18', away: true }, twoPeople());
    const second = run({ type: 'set-away', person: user(1), date: '2026-01-25', away: true }, first.program);
    expect(undo(first, second.program).people[0].away).toEqual(['2026-01-25']);
  });
  it('undoing one guest added keeps a later guest; undoing a removal keeps a later addition', () => {
    const one = { kind: 'guest', id: 'visitor-1' };
    const two = { kind: 'guest', id: 'visitor-2' };
    const first = run({ type: 'add-person', id: 'g1', person: one, date: '2026-01-18' }, twoPeople());
    const second = run({ type: 'add-person', id: 'g2', person: two, date: '2026-01-18' }, first.program);
    const undone = undo(first, second.program);
    expect(undone.people.map((entry) => entry.id)).toEqual(['p1', 'p2', 'g2']);
    const removed = run({ type: 'remove-person', person: two, date: '2026-01-18' }, second.program);
    const readded = run({ type: 'add-person', id: 'g3', person: { kind: 'guest', id: 'visitor-3' }, date: '2026-01-18' }, removed.program);
    const back = undo(removed, readded.program);
    expect(back.people.map((entry) => entry.id)).toEqual(['p1', 'p2', 'g1', 'g3', 'g2']);
  });
  it('redo brings a removed guest back with the same id', () => {
    const one = { kind: 'guest', id: 'visitor-1' };
    const added = run({ type: 'add-person', id: 'g1', person: one, date: '2026-01-18' }, twoPeople());
    const undone = run({ type: 'restore', ...added.before }, added.program).program;
    const redone = run({ type: 'restore', ...added.after }, undone).program;
    expect(redone.people[2]).toEqual({ id: 'g1', person: one, on: ['2026-01-18'] });
  });
  it('an undo of an away someone changed since is reported, not refused', () => {
    const first = run({ type: 'set-away', person: user(1), date: '2026-01-18', away: true }, twoPeople());
    const back = run({ type: 'set-away', person: user(1), date: '2026-01-18', away: false }, first.program);
    expect(undoCheck(back.program, first.after)).toMatchObject({ clean: false, structural: false });
  });
});
