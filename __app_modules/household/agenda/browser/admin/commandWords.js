// commandWords.js — one planner change in the household's words, for the
// Undo toast and the "Changes this week" list. Never names a command type.

/**
 * describeChange({ type, row, second, date, on, skipped }, { rowTitle, dateLabel, seriesTitle })
 * rowTitle(rowId) -> the row's title; dateLabel(date) -> "Tonight" or "Sun, Jan 11".
 */
export function describeChange(change, { rowTitle, dateLabel, seriesTitle }) {
  const row = change.row ? rowTitle(change.row) : 'An item';
  const when = change.date ? dateLabel(change.date) : '';
  const onWhen = when === 'Tonight' ? 'tonight' : `on ${when}`;
  switch (change.type) {
    case 'set-cell':
    case 'clear-cell':
      return `Changed ${row} ${onWhen}`;
    case 'set-cell-on':
      if (change.on === undefined) {
        return `Switched ${row} ${onWhen}`;
      }
      return change.on === false ? `${row} off ${onWhen}` : `${row} on ${onWhen}`;
    case 'set-row-on':
      return change.on === false ? `${row} off from ${when} on` : `${row} back on from ${when}`;
    case 'add-row':
      return `Added ${row}`;
    case 'add-person':
      return `Added a guest ${onWhen}`;
    case 'delete-row':
      return `Removed ${row} from ${when} on`;
    case 'update-row':
      return `Changed how ${row} is set up`;
    case 'move-row':
      return `Moved ${row}`;
    case 'swap-cells':
      return `Swapped ${row} and ${rowTitle(change.second)} ${onWhen}`;
    case 'skip-occurrence':
      return change.skipped === false ? `${seriesTitle} back ${onWhen}` : `No ${seriesTitle} ${onWhen}`;
    case 'move-occurrence':
      return `${when} held on another day`;
    case 'restore':
      return 'Undid a change';
    default:
      return 'Changed the list';
  }
}
