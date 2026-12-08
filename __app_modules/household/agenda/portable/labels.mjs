/**
 * How a meeting date reads on screen: "Sun Dec 13", or "Tonight" for the
 * meeting being held today. Shared by the server and the browser.
 */
const DATE = /^\d{4}-\d\d-\d\d$/;

const FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

/** "2026-12-13" -> "Sun Dec 13"; undefined for anything that is not a date. */
export function formatMeetingLabel(date) {
  if (typeof date !== 'string' || !DATE.test(date)) {
    return undefined;
  }
  return FORMAT.format(new Date(`${date}T00:00:00Z`)).replace(',', '');
}

/** The label of a current occurrence ({ date, isToday }). */
export function occurrenceLabel({ date, isToday }) {
  if (isToday) {
    return 'Tonight';
  }
  return formatMeetingLabel(date);
}
