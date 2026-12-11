/**
 * WithdrawApprovalRequest: the device that raised an open request takes it
 * back (a kiosk whose question changed asks a new one instead of re-binding
 * the old). The approvers' cards are dismissed and a later decision on it is
 * refused (ALREADY_DECIDED); nothing is granted or handed off.
 *
 * @module approvals/application/usecases/WithdrawApprovalRequest
 */
export class WithdrawApprovalRequest {
  #store; #config; #steps; #locks;

  constructor({ store, config, steps, locks }) {
    if (!store || !config || !steps || !locks) throw new TypeError('WithdrawApprovalRequest requires store, config, steps and locks');
    this.#store = store; this.#config = config; this.#steps = steps; this.#locks = locks;
  }

  /**
   * @param {{requestId: string, deviceId: string}} input
   * @returns {Promise<{ok: true, status: 'withdrawn'}|{ok: false, code: 'REQUEST_UNKNOWN'|'NOT_THE_REQUESTER'|'ALREADY_DECIDED'}>}
   */
  async execute({ requestId, deviceId }) {
    return this.#locks.run(requestId, async () => {
      const request = typeof requestId === 'string' ? await this.#store.get(requestId) : null;
      if (!request) return { ok: false, code: 'REQUEST_UNKNOWN' };
      if (request.deviceId !== deviceId) return { ok: false, code: 'NOT_THE_REQUESTER' };
      if (!request.open) return { ok: false, code: 'ALREADY_DECIDED' };
      const closed = request.withdraw(this.#steps.clock.nowMs());
      await this.#store.save(closed);
      await this.#steps.record('withdraw', closed, { deviceId });
      const type = this.#config.current().types.get(closed.typeId);
      if (type) await this.#steps.closed(closed, type);
      return { ok: true, status: 'withdrawn' };
    });
  }
}

export default WithdrawApprovalRequest;
