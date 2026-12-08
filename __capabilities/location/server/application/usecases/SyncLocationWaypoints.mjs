/**
 * SyncLocationWaypoints: save the store's stays of the last N days as lifelog
 * waypoints, so the day view keeps them even after the store forgets them.
 *
 * Reconciliation: waypoints from the current store account (`sourceKey`) inside
 * the window are replaced by what the store says now (a stay it deleted goes);
 * waypoints from an earlier account, or outside the window, are kept as they are.
 * Each saved waypoint carries its `sourceKey` and the user's time zone.
 *
 * Harvests for one user run one at a time.
 *
 * @module location/application/usecases/SyncLocationWaypoints
 */
import moment from 'moment-timezone';
import { sortStays, stayOverlaps } from '../../domain/Stay.mjs';
import { toWaypoint } from '../contracts/locationHistory.mjs';

export class SyncLocationWaypoints {
  #timeline; #archive; #clock; #timezoneFor;
  /** @type {Map<string, Promise<unknown>>} */
  #pending = new Map();

  /**
   * @param {Object} deps
   * @param {import('../ports/ILocationTimelineSource.mjs').ILocationTimelineSource} deps.timeline
   * @param {import('../ports/IWaypointArchive.mjs').IWaypointArchive} deps.archive
   * @param {import('../ports/IClock.mjs').IClock} deps.clock
   * @param {(user: string) => string} [deps.timezoneFor]
   */
  constructor({ timeline, archive, clock, timezoneFor = () => 'UTC' }) {
    if (!timeline || !archive || !clock) throw new TypeError('SyncLocationWaypoints requires timeline, archive and clock');
    this.#timeline = timeline; this.#archive = archive; this.#clock = clock; this.#timezoneFor = timezoneFor;
  }

  /** Whether a harvest is running. */
  status() { return { harvesting: this.#pending.size > 0 }; }

  /**
   * @param {string} user
   * @param {{days?: number}} [options] - look back this many local days, today included (default 30)
   * @returns {Promise<{count: number, status: 'success'|'skipped'|'error', reason?: string, error?: string, stats?: Object}>}
   */
  async execute(user, options = {}) {
    const previous = this.#pending.get(user);
    const pending = (previous?.catch(() => {}) ?? Promise.resolve()).then(() => this.#sync(user, options));
    this.#pending.set(user, pending);
    try {
      return await pending;
    } finally {
      if (this.#pending.get(user) === pending) this.#pending.delete(user);
    }
  }

  async #sync(user, { days = 30 }) {
    if (!Number.isSafeInteger(days) || days < 1) throw new Error('Invalid location history lookback');
    const timezone = this.#timezoneFor(user) || 'UTC';
    const now = moment(this.#clock.now()).tz(timezone);
    const from = now.clone().startOf('day').subtract(days - 1, 'days').toISOString();
    const to = now.toISOString();
    const read = await this.#timeline.stays({ user, from, to });
    if (read.kind === 'unconfigured') return { count: 0, status: 'skipped', reason: 'unconfigured' };
    if (read.kind !== 'ok') return { count: 0, status: 'error', error: 'Location history unavailable' };

    const existing = (await this.#archive.load(user)) ?? [];
    if (!Array.isArray(existing)) throw new Error('Invalid saved location history');
    const current = new Map(sortStays(read.stays.filter((stay) => stayOverlaps(stay, from, to)))
      .map((stay) => [stay.id, { ...toWaypoint(stay), sourceKey: read.sourceKey, timezone }]));
    const retained = existing.filter((waypoint) => waypoint.sourceKey !== read.sourceKey ||
      (!current.has(waypoint.id) && (waypoint.departureAt <= from || waypoint.arrivalAt >= to)));
    await this.#archive.save(user, [...retained, ...current.values()]);
    return { count: current.size, status: 'success', stats: { total: retained.length + current.size } };
  }
}

export default SyncLocationWaypoints;
