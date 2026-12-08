/**
 * Whether a row or a person takes part on a meeting date.
 * A row is 'on' (it plays), 'off' (listed unchecked) or 'absent'
 * (not in that date's list at all).
 */
export function rowState(row, date) {
  if (row.on?.includes(date)) {
    return 'on';
  }
  const span = row.span;
  if (!span) {
    return 'absent';
  }
  if (date < span.from) {
    return 'absent';
  }
  if (span.until && date > span.until) {
    return 'absent';
  }
  if (row.off?.includes(date)) {
    return 'off';
  }
  if (row.off_from && date >= row.off_from) {
    return 'off';
  }
  return 'on';
}

/** People with no one-date list are the standing people a rotation walks. */
export function standingPeople(program) {
  return program.people.filter((person) => !person.on);
}

/**
 * A standing person is present except on the dates they are `away`; a
 * one-date person only on their dates.
 */
export function personPresent(person, date) {
  if (!person.on) {
    return !person.away?.includes(date);
  }
  return person.on.includes(date);
}
