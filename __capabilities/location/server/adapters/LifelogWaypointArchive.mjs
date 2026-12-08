/**
 * LifelogWaypointArchive: IWaypointArchive over the user lifelog store, which
 * is injected (`load(user, source)`, `save(user, source, data)`), as the lifelog
 * source `location-waypoints`. Lifelog's `LocationWaypointsExtractor` reads the
 * same file.
 *
 * @module location/adapters/LifelogWaypointArchive
 */
import { IWaypointArchive } from '../application/ports/IWaypointArchive.mjs';
import { LOCATION_LIFELOG_SOURCES } from '../domain/LifelogSources.mjs';

export class LifelogWaypointArchive extends IWaypointArchive {
  #load; #save;

  /**
   * @param {Object} deps
   * @param {(user: string, source: string) => unknown} deps.load - strict: throws when unreadable
   * @param {(user: string, source: string, data: unknown) => unknown} deps.save - throws when not saved
   */
  constructor({ load, save }) {
    super();
    if (typeof load !== 'function' || typeof save !== 'function') throw new TypeError('LifelogWaypointArchive requires load and save');
    this.#load = load; this.#save = save;
  }

  async load(user) {
    return (await this.#load(user, LOCATION_LIFELOG_SOURCES.waypoints)) ?? null;
  }

  async save(user, waypoints) {
    await this.#save(user, LOCATION_LIFELOG_SOURCES.waypoints, waypoints);
  }
}

export default LifelogWaypointArchive;
