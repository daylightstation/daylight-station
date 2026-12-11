/**
 * PublishDailyBaselines: at boot and at each local day start, an explicit
 * `false` for every configured subject of every type that holds no live grant.
 * Missing evidence is indeterminate in State Gates, which would mark the day's
 * decisions degraded; a false keeps them exact. A subject with a live grant gets
 * its grant again instead, so a grant that spans midnight is not cut short.
 *
 * @module approvals/application/usecases/PublishDailyBaselines
 */
import { localDay } from '../../domain/ApprovalTerms.mjs';

export class PublishDailyBaselines {
  #store; #config; #grants; #steps; #logger;
  #lastDay = null;

  constructor({ store, config, grants, steps, logger = null }) {
    if (!store || !config || !grants || !steps) throw new TypeError('PublishDailyBaselines requires store, config, grants and steps');
    this.#store = store; this.#config = config; this.#grants = grants; this.#steps = steps; this.#logger = logger;
  }

  /**
   * Publishes when the local day differs from the last run's (the first run
   * always publishes). Answers the slots written.
   * @returns {Promise<{published: number, day: string, skipped: boolean}>}
   */
  async execute({ force = false } = {}) {
    const clock = this.#steps.clock;
    const nowMs = clock.nowMs();
    const day = localDay(nowMs, clock.timezone());
    if (!force && day === this.#lastDay) return { published: 0, day, skipped: true };
    const requests = await this.#store.list();
    const done = new Set();
    let published = 0;
    const types = this.#config.current().types;
    for (const type of types.values()) {
      if (type.handoff) continue;
      for (const subjectId of type.subjects) {
        const slot = `${type.claimType}|${subjectId}`;
        if (done.has(slot)) continue;
        done.add(slot);
        try {
          if (requests.some((r) => r.subjectId === subjectId && types.get(r.typeId)?.claimType === type.claimType && r.grantLive(nowMs))) {
            await this.#steps.syncGrant(type, subjectId);
          } else {
            await this.#grants.publish({ claimType: type.claimType, subjectId, value: false, nowMs });
          }
          published += 1;
        } catch (error) {
          this.#logger?.error?.('approvals.baseline-failed', { claimType: type.claimType, subjectId, error: error.message });
        }
      }
    }
    this.#lastDay = day;
    this.#logger?.info?.('approvals.baseline', { day, published });
    return { published, day, skipped: false };
  }
}

export default PublishDailyBaselines;
