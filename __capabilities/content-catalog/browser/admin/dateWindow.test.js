import { describe, expect, it } from 'vitest';
import { DATE_COLUMN_WIDTH, fittingCount, visibleWindow } from './dateWindow.js';

const columns = [
  { key: 'd0', readOnly: true },
  { key: 'd1', readOnly: true },
  { key: 'd2', current: true },
  { key: 'd3' },
  { key: 'd4' },
  { key: 'd5' },
  { key: 'd6' },
];
const keys = (window) => window.columns.map((column) => column.key);

describe('fittingCount', () => {
  it('fits whole date columns into the room the row leaves, never a part of one', () => {
    expect(DATE_COLUMN_WIDTH).toBeGreaterThanOrEqual(170);
    expect(DATE_COLUMN_WIDTH).toBeLessThanOrEqual(190);
    expect(fittingCount({ available: DATE_COLUMN_WIDTH * 4 + 30 })).toBe(4);
    expect(fittingCount({ available: DATE_COLUMN_WIDTH * 4 - 1 })).toBe(3);
  });
  it('is always at least one date', () => {
    expect(fittingCount({ available: 40 })).toBe(1);
  });
  it('shows every date while the room is not known yet', () => {
    expect(fittingCount({ available: 0 })).toBe(Infinity);
  });
});

describe('visibleWindow', () => {
  it('opens on the current date with one date before it when three still follow', () => {
    expect(keys(visibleWindow({ columns, count: 5 }))).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
  });
  it('drops the date before to keep three upcoming dates in view', () => {
    expect(keys(visibleWindow({ columns, count: 4 }))).toEqual(['d2', 'd3', 'd4', 'd5']);
  });
  it('opens on the focused date when there is one', () => {
    expect(keys(visibleWindow({ columns: [...columns, { key: 'd7' }], count: 5, focusKey: 'd4' })))
      .toEqual(['d3', 'd4', 'd5', 'd6', 'd7']);
    expect(keys(visibleWindow({ columns, count: 3, focusKey: 'd4' }))).toEqual(['d4', 'd5', 'd6']);
  });
  it('shows only the focused date when one fits', () => {
    expect(keys(visibleWindow({ columns, count: 1, focusKey: 'd4' }))).toEqual(['d4']);
  });
  it('moves by one date and stops at either end', () => {
    const first = visibleWindow({ columns, count: 4, start: 0 });
    expect(keys(first)).toEqual(['d0', 'd1', 'd2', 'd3']);
    expect(first.canPrevious).toBe(false);
    expect(first.canNext).toBe(true);
    const last = visibleWindow({ columns, count: 4, start: 9 });
    expect(keys(last)).toEqual(['d3', 'd4', 'd5', 'd6']);
    expect(last.canNext).toBe(false);
    expect(last.start).toBe(3);
  });
  it('shows everything, with nothing to step, when everything fits', () => {
    const all = visibleWindow({ columns, count: Infinity });
    expect(keys(all)).toHaveLength(7);
    expect(all.canPrevious || all.canNext).toBe(false);
  });
});
