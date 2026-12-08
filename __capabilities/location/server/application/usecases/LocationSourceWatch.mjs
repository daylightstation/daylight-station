/**
 * LocationSourceWatch: notices when a user's phone stops reporting positions.
 *
 * Run on a schedule (composition owns the timer). For each user whose store
 * answers anything other than `unconfigured`, it reads the newest point of the
 * last 48 hours and the witness, applies the domain gap rule and reports the
 * result through ISourceHealthSink. A store that refuses its credential is
 * reported as a failure, so three in a row reach the household's health push;
 * any other outage is skipped (the next run tries again).
 *
 * @module location/application/usecases/LocationSourceWatch
 */
import { evaluateSourceGap } from '../../domain/SourceGap.mjs';

const LOOKBACK_MS = 48 * 60 * 60 * 1000;

export class LocationSourceWatch {
  #timeline; #witness; #sink; #clock; #listUsers; #heartbeatExpected; #logger;

  /**
   * @param {Object} deps
   * @param {import('../ports/ILocationTimelineSource.mjs').ILocationTimelineSource} deps.timeline
   * @param {import('../ports/IPresenceWitness.mjs').IPresenceWitness} deps.witness
   * @param {import('../ports/ISourceHealthSink.mjs').ISourceHealthSink} deps.sink
   * @param {import('../ports/IClock.mjs').IClock} deps.clock
   * @param {() => string[]} deps.listUsers - household usernames
   * @param {(user: string) => boolean} [deps.heartbeatExpected] - the user's source reports while still
   * @param {Object} [deps.logger]
   */
  constructor({ timeline, witness, sink, clock, listUsers, heartbeatExpected = () => false, logger = console }) {
    if (!timeline || !witness || !sink || !clock || typeof listUsers !== 'function') {
      throw new TypeError('LocationSourceWatch requires timeline, witness, sink, clock and listUsers');
    }
    this.#timeline = timeline; this.#witness = witness; this.#sink = sink; this.#clock = clock;
    this.#listUsers = listUsers; this.#heartbeatExpected = heartbeatExpected; this.#logger = logger;
  }

  /** Check every household user, one at a time. Never rejects. */
  async run() {
    const outcomes = {};
    let users = [];
    try {
      users = [...new Set(this.#listUsers() ?? [])].filter((user) => typeof user === 'string' && user);
    } catch (error) {
      this.#logger.warn?.('location.watch.users_failed', { error: error?.message });
    }
    for (const user of users) {
      try {
        outcomes[user] = await this.checkUser(user);
      } catch (error) {
        this.#logger.warn?.('location.watch.check_failed', { user, error: error?.message });
        outcomes[user] = 'error';
      }
    }
    return outcomes;
  }

  /**
   * @param {string} user
   * @returns {Promise<'skipped'|'failed'|'gap'|'ok'>}
   */
  async checkUser(user) {
    const nowMs = this.#clock.now();
    const since = new Date(nowMs - LOOKBACK_MS).toISOString();
    const last = await this.#timeline.lastPointAt({ user, since });
    if (last.kind === 'unconfigured') return 'skipped';
    if (last.kind !== 'ok') {
      if (last.reason === 'auth') {
        await this.#sink.report({ user, error: 'auth_failed: the location store refused its credential' });
        return 'failed';
      }
      this.#logger.info?.('location.watch.store_unavailable', { user });
      return 'skipped';
    }
    const witness = await this.#witness.lastMovedAt({ user });
    const { gap, reason } = evaluateSourceGap({
      nowMs, lastAt: last.at, witness, heartbeatExpected: Boolean(this.#heartbeatExpected(user)),
    });
    if (gap) this.#logger.info?.('location.watch.gap', { user, lastAt: last.at, reason });
    await this.#sink.report({ user, latestAt: last.at, gap });
    return gap ? 'gap' : 'ok';
  }
}

export default LocationSourceWatch;
