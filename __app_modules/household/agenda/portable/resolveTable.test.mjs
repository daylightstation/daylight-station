import { describe, it, expect } from 'vitest';
import { resolveTable } from './resolveTable.mjs';

const dates = ['2026-01-04', '2026-01-11', '2026-01-18'];
const base = (rows) => ({
  people: [],
  occurrences: {},
  sections: [{ uid: 'main', rows: Object.keys(rows) }],
  rows,
});
const span = { from: '2026-01-04', until: null };
const cell = (table, date, rowId) => table.find((c) => c.date === date).rows.find((r) => r.rowId === rowId);

describe('repeat', () => {
  it('uses the row item every date', () => {
    const program = base({ a: { item: { input: 'src:1', action: 'Open' }, rule: { kind: 'repeat' }, span } });
    const table = resolveTable({ program, dates });
    expect(cell(table, '2026-01-18', 'a')).toMatchObject({
      state: 'on',
      source: 'rule',
      item: { input: 'src:1', action: 'Open' },
    });
  });
  it('a cell is that date only; a carry cell is from that date on', () => {
    const cells = { '2026-01-04': { input: 'src:9' }, '2026-01-11': { input: 'src:2', carry: true } };
    const program = base({ a: { item: { input: 'src:1' }, rule: { kind: 'repeat' }, span, cells } });
    const table = resolveTable({ program, dates });
    expect(cell(table, '2026-01-04', 'a')).toMatchObject({ source: 'planned', item: { input: 'src:9' } });
    expect(cell(table, '2026-01-11', 'a')).toMatchObject({ source: 'planned', item: { input: 'src:2' } });
    expect(cell(table, '2026-01-18', 'a')).toMatchObject({ source: 'rule', item: { input: 'src:2' } });
  });
  it('a cell may set other list-item fields for its date, and never leaks its flags', () => {
    const cells = { '2026-01-11': { input: 'src:2', title: 'Special', once: true } };
    const program = base({ a: { title: 'A', item: { input: 'src:1' }, rule: { kind: 'repeat' }, span, cells } });
    const resolved = cell(resolveTable({ program, dates }), '2026-01-11', 'a');
    expect(resolved.item).toEqual({ input: 'src:2', title: 'Special' });
  });
});

describe('pick', () => {
  const rows = {
    h: { item: {}, rule: { kind: 'pick', when_empty: 'hold' }, span, cells: { '2026-01-04': { input: 'src:7' } } },
  };
  it('holds the previous value and flags it', () => {
    const table = resolveTable({ program: base(rows), dates });
    expect(cell(table, '2026-01-11', 'h')).toMatchObject({ item: { input: 'src:7' }, source: 'rule' });
    expect(cell(table, '2026-01-11', 'h').flags).toContain('not_picked');
    expect(cell(table, '2026-01-04', 'h').flags).not.toContain('not_picked');
  });
  it('starts from the held value', () => {
    const program = base({ h: { item: {}, rule: { kind: 'pick', when_empty: 'hold' }, span } });
    const table = resolveTable({ program, dates, held: { h: 'src:5' } });
    expect(cell(table, '2026-01-04', 'h').item.input).toBe('src:5');
  });
  it('with nothing to hold, the cell is empty and flagged', () => {
    const program = base({ h: { item: {}, rule: { kind: 'pick', when_empty: 'hold' }, span } });
    const resolved = cell(resolveTable({ program, dates }), '2026-01-04', 'h');
    expect(resolved.item).toEqual({});
    expect(resolved.flags).toContain('not_picked');
  });
  it('when_empty off leaves the row off', () => {
    const program = base({ h: { item: {}, rule: { kind: 'pick', when_empty: 'off' }, span } });
    expect(cell(resolveTable({ program, dates }), '2026-01-04', 'h').state).toBe('off');
  });
  it('flags a value repeated from the previous meeting', () => {
    const cells = { '2026-01-04': { input: 'src:7' }, '2026-01-11': { input: 'src:7' } };
    const program = base({ h: { item: {}, rule: { kind: 'pick', when_empty: 'hold' }, span, cells } });
    const table = resolveTable({ program, dates });
    expect(cell(table, '2026-01-04', 'h').flags).not.toContain('repeats_last');
    expect(cell(table, '2026-01-11', 'h').flags).toContain('repeats_last');
  });
});

describe('columns', () => {
  it('marks a skipped date and resolves no rows for it', () => {
    const program = {
      ...base({ a: { item: { input: 'src:1' }, rule: { kind: 'repeat' }, span } }),
      occurrences: { '2026-01-11': { skipped: true } },
    };
    const table = resolveTable({ program, dates });
    expect(table[1]).toMatchObject({ date: '2026-01-11', skipped: true, rows: [] });
  });
  it('reports where a moved meeting is held', () => {
    const program = {
      ...base({ a: { item: { input: 'src:1' }, rule: { kind: 'repeat' }, span } }),
      occurrences: { '2026-01-11': { held_on: '2026-01-12' } },
    };
    expect(resolveTable({ program, dates })[1]).toMatchObject({ skipped: false, heldOn: '2026-01-12' });
  });
  it('lists an off row unchecked and omits an absent one', () => {
    const program = base({
      a: { item: { input: 'src:1' }, rule: { kind: 'repeat' }, span, off: ['2026-01-04'] },
      b: { item: { input: 'src:2' }, rule: { kind: 'repeat' }, on: ['2026-01-11'] },
    });
    const table = resolveTable({ program, dates });
    expect(cell(table, '2026-01-04', 'a').state).toBe('off');
    expect(cell(table, '2026-01-04', 'b')).toBeUndefined();
    expect(cell(table, '2026-01-11', 'b').state).toBe('on');
  });
  it('keeps section order across sections', () => {
    const program = {
      people: [],
      occurrences: {},
      sections: [{ uid: 'one', rows: ['b'] }, { uid: 'two', rows: ['a'] }],
      rows: {
        a: { item: { input: 'src:1' }, rule: { kind: 'repeat' }, span },
        b: { item: { input: 'src:2' }, rule: { kind: 'repeat' }, span },
      },
    };
    expect(resolveTable({ program, dates })[0].rows.map((row) => row.rowId)).toEqual(['b', 'a']);
  });
  it('does not change the program it is given', () => {
    const program = base({ a: { item: { input: 'src:1' }, rule: { kind: 'repeat' }, span } });
    const before = structuredClone(program);
    resolveTable({ program, dates });
    expect(program).toEqual(before);
  });
});
