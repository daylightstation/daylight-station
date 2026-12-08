// dateColumns.js — helpers shared by the list table's header and rows when a
// host gives the table date columns (ListDraftEditor `columns`).

/**
 * Data attributes that mark a date column's state for styling: the current
 * date, a held (read-only) date, a skipped date.
 * @param {{key: string, current?: boolean, readOnly?: boolean, skipped?: boolean}} column
 */
export function columnStateAttributes(column) {
  return {
    'data-current': column.current ? '' : undefined,
    'data-held': column.readOnly ? '' : undefined,
    'data-skipped': column.skipped ? '' : undefined,
  };
}

// Plain-language text for the marks a host may put on a cell.
const FLAG_TEXT = {
  not_picked: 'Not chosen yet, so last week’s stays',
  repeats_last_week: 'Same as last week',
  used_recently: 'Used in the last few weeks',
  sequence_finished: 'Nothing left to play next',
  cannot_play: 'This can no longer be played',
};

/** The tooltip text for each known flag, in order; unknown flags are dropped. */
export function flagDescriptions(flags) {
  if (!Array.isArray(flags)) return [];
  return flags.map((flag) => FLAG_TEXT[flag]).filter(Boolean);
}
