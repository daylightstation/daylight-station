/**
 * GetApprovalRequest and ListActiveGrants: what a requester and a scope-reading
 * consumer may read. Times are ISO strings; approvers appear by display name.
 *
 * @module approvals/application/usecases/GetApprovalRequest
 */
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());

export class GetApprovalRequest {
  #store; #directory;

  constructor({ store, directory }) {
    if (!store || !directory) throw new TypeError('GetApprovalRequest requires store and directory');
    this.#store = store; this.#directory = directory;
  }

  /** @returns {Promise<{ok: true, request: Object}|{ok: false, code: 'REQUEST_UNKNOWN'}>} */
  async execute(requestId) {
    const request = await this.#store.get(requestId);
    if (!request) return { ok: false, code: 'REQUEST_UNKNOWN' };
    return {
      ok: true,
      request: {
        requestId: request.id, type: request.typeId, subjectId: request.subjectId, deviceId: request.deviceId,
        item: request.item, status: request.status, terms: request.terms, message: request.message,
        decidedBy: request.decisions.map((d) => this.#directory.displayName(d.userId)),
        raisedAt: iso(request.raisedAt), expiresAt: iso(request.expiresAt), validUntil: iso(request.validUntil),
      },
    };
  }
}

export class ListActiveGrants {
  #store; #config; #clock;

  constructor({ store, config, clock }) {
    if (!store || !config || !clock) throw new TypeError('ListActiveGrants requires store, config and clock');
    this.#store = store; this.#config = config; this.#clock = clock;
  }

  /**
   * @param {{subjectId: string, entitlement?: string|null}} input
   * @returns {Promise<{requestId: string, type: string, terms: Object, validUntil: string}[]>}
   */
  async execute({ subjectId, entitlement = null }) {
    const nowMs = this.#clock.nowMs();
    const types = this.#config.current().types;
    return (await this.#store.list())
      .filter((r) => r.subjectId === subjectId && r.grantLive(nowMs))
      .filter((r) => !entitlement || types.get(r.typeId)?.entitlement === entitlement)
      .map((r) => ({ requestId: r.id, type: r.typeId, terms: r.terms, validUntil: iso(r.validUntil) }));
  }
}

export default GetApprovalRequest;
