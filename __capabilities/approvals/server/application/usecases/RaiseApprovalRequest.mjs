/**
 * RaiseApprovalRequest: a requester device asks for a subject. Checks the type,
 * the device and the subject, the open and daily limits, and that a grant of
 * this type would reach its entitlement; then records the request and asks the
 * first approvers.
 *
 * Answers `{ok: true, requestId, status, expiresAt}` or `{ok: false, code}`:
 * UNKNOWN_TYPE, REQUESTER_NOT_ALLOWED, SUBJECT_NOT_ALLOWED, ALREADY_OPEN,
 * LIMIT_REACHED, ITEM_INVALID, NOTE_INVALID, TYPE_NOT_WIRED.
 *
 * @module approvals/application/usecases/RaiseApprovalRequest
 */
import { ApprovalRequest } from '../../domain/ApprovalRequest.mjs';
import { localDay } from '../../domain/ApprovalTerms.mjs';
import { ApprovalError } from '../../domain/ApprovalError.mjs';

export class RaiseApprovalRequest {
  #store; #config; #grants; #ids; #steps; #locks; #logger;

  constructor({ store, config, grants, ids, steps, locks, logger = null }) {
    if (!store || !config || !grants || !ids || !steps || !locks) {
      throw new TypeError('RaiseApprovalRequest requires store, config, grants, ids, steps and locks');
    }
    this.#store = store; this.#config = config; this.#grants = grants; this.#ids = ids;
    this.#steps = steps; this.#locks = locks; this.#logger = logger;
  }

  /**
   * @param {{type: string, subjectId: string, deviceId: string, item?: {contentId: string, label: string}|null, note?: string|null}} input
   */
  async execute({ type: typeId, subjectId, deviceId, item = null, note = null }) {
    const type = this.#config.current().types.get(typeId);
    if (!type) return { ok: false, code: 'UNKNOWN_TYPE' };
    // One raise at a time per (type, subject), so two taps cannot both pass the limits.
    return this.#locks.run(`raise:${typeId}:${subjectId}`, async () => {
      const clock = this.#steps.clock;
      const nowMs = clock.nowMs();
      let request;
      try {
        request = ApprovalRequest.raise({ id: this.#ids.next(), type, subjectId, deviceId, item, note, nowMs });
      } catch (error) {
        if (error instanceof ApprovalError) return { ok: false, code: error.code };
        throw error;
      }
      const mine = (await this.#store.list()).filter((r) => r.typeId === typeId && r.subjectId === subjectId);
      if (mine.filter((r) => r.open && r.expiresAt > nowMs).length >= type.limits.openPerSubject) return { ok: false, code: 'ALREADY_OPEN' };
      const today = localDay(nowMs, clock.timezone());
      if (type.limits.perDay != null && mine.filter((r) => localDay(r.raisedAt, clock.timezone()) === today).length >= type.limits.perDay) {
        return { ok: false, code: 'LIMIT_REACHED' };
      }
      const refusal = type.handoff
        ? (this.#steps.handoffFor(type) ? null : 'handoff_not_wired')
        : await this.#grants.refusal(type);
      if (refusal) {
        this.#logger?.warn?.('approvals.type-not-wired', { typeId, path: `request_types.${typeId}.claim_type`, reason: refusal });
        return { ok: false, code: 'TYPE_NOT_WIRED', reason: refusal };
      }
      await this.#store.save(request);
      await this.#steps.record('raise', request, { deviceId, hasItem: !!request.item, expiresAt: request.expiresAt });
      return this.#locks.run(request.id, async () => {
        const asked = await this.#steps.askDue(request, type);
        await this.#store.save(asked);
        return { ok: true, requestId: asked.id, status: asked.status, expiresAt: asked.expiresAt };
      });
    });
  }
}

export default RaiseApprovalRequest;
