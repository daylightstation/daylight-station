// commandWords.js — one planner change in the household's words, for the
// Undo toast and the "Changes this week" list. Never names a command type.

/**
 * describeChange({ type, row, second, date, on, skipped, person, away }, words)
 * words: { rowTitle, dateLabel, seriesTitle, personName }
 * rowTitle(rowId) -> the row's title; dateLabel(date) -> "Tonight" or "Sun, Jan 11";
 * personName({kind, id}) -> the directory's name, or null.
 */
export function describeChange(change, { rowTitle, dateLabel, seriesTitle, personName }) {
  const row = change.row ? rowTitle(change.row) : 'An item';
  const name = (change.person && personName?.(change.person)) || null;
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
      return `Added ${name || 'a guest'} ${onWhen}`;
    case 'remove-person':
      return `Took ${name || 'a guest'} off ${onWhen}`;
    case 'set-away':
      if (change.away === undefined) {
        return `Changed who's here ${onWhen}`;
      }
      return `${name || 'Someone'} ${change.away ? 'away' : 'back'} ${onWhen}`;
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

const REFUSALS = {
  held_occurrence: 'That date has already been held.',
  not_a_meeting_date: 'The meeting day changed, so that date is no longer a meeting.',
  undo_conflict: 'A later change has to be undone first.',
  unknown_row: 'That item is no longer here.',
  not_found: 'That is no longer here.',
  resource_moved: 'This has moved.',
  revision_conflict: 'Someone changed this first.',
  idempotency_conflict: 'Someone changed this first.',
  stale_op: 'Someone changed this first.',
  person_archived: 'That guest is archived.',
  person_unknown: 'That guest is no longer in the people list.',
};

/**
 * Why a change was refused, in the household's words, from the refusal's
 * code. The server's message is never shown.
 */
export function describeRefusal(code) {
  return REFUSALS[code] || "That change couldn't be saved.";
}
