/**
 * IntakeRouteTable - in-memory record of where each phone's audio is routed.
 *
 * One entry per source id, kept until its session ends:
 *   screen    — the screen showing `intake:<id>` (null when none)
 *   settled   — auto-routing is done for this session (routed, skipped,
 *               failed, or moved/stopped by hand): never auto-route it again
 *   atBoot    — the session was already playing when the backend started
 *
 * Nothing is persisted: after a restart every live session counts as
 * present-at-boot and is left where it is.
 */
export class IntakeRouteTable {
  /** @type {Map<string, { screen: string|null, settled: boolean, atBoot: boolean }>} */
  #entries = new Map();

  #entry(sourceId) {
    let entry = this.#entries.get(sourceId);
    if (!entry) {
      entry = { screen: null, settled: false, atBoot: false };
      this.#entries.set(sourceId, entry);
    }
    return entry;
  }

  /** @returns {string|null} */
  screenOf(sourceId) {
    return this.#entries.get(sourceId)?.screen ?? null;
  }

  setScreen(sourceId, screen) {
    this.#entry(sourceId).screen = screen ?? null;
  }

  isSettled(sourceId) {
    return this.#entries.get(sourceId)?.settled === true;
  }

  settle(sourceId) {
    this.#entry(sourceId).settled = true;
  }

  isAtBoot(sourceId) {
    return this.#entries.get(sourceId)?.atBoot === true;
  }

  markAtBoot(sourceId) {
    const entry = this.#entry(sourceId);
    entry.atBoot = true;
    entry.settled = true;
  }

  /** The session ended: the next one starts clean. */
  forget(sourceId) {
    this.#entries.delete(sourceId);
  }
}

export default IntakeRouteTable;
