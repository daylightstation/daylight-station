/**
 * Port: a user's upcoming calendar events, as the household last harvested them.
 *
 * An event: {id, summary, start, allDay, calendarId, calendarPrimary, location}.
 * `start` is an ISO time with its offset for a timed event, a date for an all-day
 * one. `calendarId` is the calendar the event came from (null when the harvest
 * predates it); `calendarPrimary` is true for the user's own primary calendar.
 */
export class IUpcomingEventsReader {
  /** @param {string} username @returns {Promise<Array<Object>>} soonest first */
  async upcoming(username) { throw new Error('IUpcomingEventsReader.upcoming must be implemented'); }
}
