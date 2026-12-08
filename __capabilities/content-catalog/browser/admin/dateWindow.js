// dateWindow.js — which date columns a dated table shows: as many whole
// columns as fit beside the row's own columns, opening on the current (or
// focused) date, with one date before it only when three upcoming dates still
// fit, and moved one date at a time.

/** The width of one date column, in px. ContentLists.scss uses the same number. */
export const DATE_COLUMN_WIDTH = 170;

/** Dates after the opening one that stay in view before a date before it may show. */
const UPCOMING_IN_VIEW = 3;

/**
 * How many whole date columns fit in `available` px. Infinity while the room
 * is not known (nothing measured yet), so every date shows.
 */
export function fittingCount({ available, columnWidth = DATE_COLUMN_WIDTH }) {
  if (!(available > 0)) {
    return Infinity;
  }
  return Math.max(1, Math.floor(available / columnWidth));
}

function defaultStart(columns, count, focusKey) {
  let focus = columns.findIndex((column) => column.key === focusKey);
  if (focus < 0) {
    focus = columns.findIndex((column) => column.current);
  }
  if (focus < 0) {
    focus = 0;
  }
  // One date before the opening one shows only when three upcoming still fit.
  return count > UPCOMING_IN_VIEW + 1 ? focus - 1 : focus;
}

/**
 * The columns shown: {columns, start, canPrevious, canNext}.
 * `start` (an index) is where stepping has moved the window; without it the
 * window opens on `focusKey`, else the current column, with one date before.
 */
export function visibleWindow({ columns, count, focusKey, start }) {
  if (!Number.isFinite(count) || count >= columns.length) {
    return { columns, start: 0, canPrevious: false, canNext: false };
  }
  const wanted = Number.isInteger(start) ? start : defaultStart(columns, count, focusKey);
  const clamped = Math.min(Math.max(wanted, 0), columns.length - count);
  return {
    columns: columns.slice(clamped, clamped + count),
    start: clamped,
    canPrevious: clamped > 0,
    canNext: clamped + count < columns.length,
  };
}
