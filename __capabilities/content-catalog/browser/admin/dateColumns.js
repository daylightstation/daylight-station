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
