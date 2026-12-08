/**
 * EscalateApprovalRequests: on each tick, asks the approvers each open request
 * has come due for (escalation steps), and again any whose card no device took.
 * With `resend` (once, at boot) every asked approver gets a fresh card: the nonces
 * the earlier cards carried did not survive the restart. Works from the store,
 * so a restart loses nothing else.
 *
 * @module approvals/application/usecases/EscalateApprovalRequests
 */
export class EscalateApprovalRequests {
  #store; #config; #steps; #locks; #logger;

  constructor({ store, config, steps, locks, logger = null }) {
    if (!store || !config || !steps || !locks) throw new TypeError('EscalateApprovalRequests requires store, config, steps and locks');
    this.#store = store; this.#config = config; this.#steps = steps; this.#locks = locks; this.#logger = logger;
  }

  /** @returns {Promise<{asked: number}>} the requests that sent a card */
  async execute({ resend = false } = {}) {
    const nowMs = this.#steps.clock.nowMs();
    const open = (await this.#store.list()).filter((r) => r.open && r.expiresAt > nowMs);
    let asked = 0;
    for (const candidate of open) {
      const type = this.#config.current().types.get(candidate.typeId);
      if (!type) continue;
      try {
        const changed = await this.#locks.run(candidate.id, async () => {
          const request = await this.#store.get(candidate.id);
          if (!request?.open) return false;
          const next = await this.#steps.askDue(request, type, { resend });
          if (next === request) return false;
          await this.#store.save(next);
          return true;
        });
        if (changed) asked += 1;
      } catch (error) {
        this.#logger?.error?.('approvals.escalate-failed', { requestId: candidate.id, error: error.message });
      }
    }
    return { asked };
  }
}

export default EscalateApprovalRequests;
