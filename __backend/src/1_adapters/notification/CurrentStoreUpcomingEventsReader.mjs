import { IUpcomingEventsReader } from '#apps/notification/ports/IUpcomingEventsReader.mjs';

/**
 * Upcoming events from the current-state store GCalHarvester fills
 * (`currentStore.save(username, 'calendar', events)`, users/<user>/current/calendar.yml),
 * in the port's shape. Reads the file on every call: the harvest replaces it every
 * few minutes.
 */
export class CurrentStoreUpcomingEventsReader extends IUpcomingEventsReader {
  #loadCurrent;

  /** @param {{loadCurrent: (username: string, service: string) => any}} deps */
  constructor({ loadCurrent } = {}) {
    super();
    if (typeof loadCurrent !== 'function') throw new Error('CurrentStoreUpcomingEventsReader requires loadCurrent');
    this.#loadCurrent = loadCurrent;
  }

  async upcoming(username) {
    const saved = await this.#loadCurrent(username, 'calendar');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(e => e && typeof e.id === 'string' && e.id && typeof (e.startDateTime || e.startDate) === 'string')
      .map(e => ({
        id: e.id,
        summary: typeof e.summary === 'string' ? e.summary : null,
        start: e.startDateTime || e.startDate,
        allDay: !!e.allday,
        location: typeof e.location === 'string' ? e.location : null,
        calendarId: typeof e.calendarId === 'string' ? e.calendarId : null,
        calendarPrimary: e.calendarPrimary === true,
      }));
  }
}
