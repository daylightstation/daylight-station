/**
 * ExpireApprovalRequests: on each tick, closes every open request past its
 * expiry as its type's `on_expiry` says, and ends every grant past its
 * `validUntil` (State Gates gets `false`, or the next live grant), so a gate
 * returns to unsatisfied instead of going stale.
 *
 * @module approvals/application/usecases/ExpireApprovalRequests
 */
export class ExpireApprovalRequests {
  #store; #config; #steps; #locks; #logger;

  constructor({ store, config, steps, locks, logger = null }) {
    if (!store || !config || !steps || !locks) throw new TypeError('ExpireApprovalRequests requires store, config, steps and locks');
    this.#store = store; this.#config = config; this.#steps = steps; this.#locks = locks; this.#logger = logger;
  }

  /** @returns {Promise<{expired: number, grantsEnded: number}>} */
  async execute() {
    const clock = this.#steps.clock;
    const nowMs = clock.nowMs();
    const all = await this.#store.list();
    let expired = 0;
    let grantsEnded = 0;
    for (const candidate of all) {
      const type = this.#config.current().types.get(candidate.typeId);
      if (!type) continue;
      const due = (candidate.open && candidate.expiresAt <= nowMs) || candidate.endGrant(nowMs);
      if (!due) continue;
      try {
        await this.#locks.run(candidate.id, async () => {
          const request = await this.#store.get(candidate.id);
          if (!request) return;
          const closed = request.expire(type, nowMs, clock.timezone());
          if (closed) {
            await this.#store.save(closed);
            await this.#steps.record('expiry', closed, { outcome: closed.status });
            await this.#steps.closed(closed, type);
            expired += 1;
            return;
          }
          const ended = request.endGrant(nowMs);
          if (ended) {
            await this.#store.save(ended);
            await this.#steps.syncGrant(type, ended.subjectId);
            grantsEnded += 1;
          }
        });
      } catch (error) {
        this.#logger?.error?.('approvals.expire-failed', { requestId: candidate.id, error: error.message });
      }
    }
    return { expired, grantsEnded };
  }
}

export default ExpireApprovalRequests;
