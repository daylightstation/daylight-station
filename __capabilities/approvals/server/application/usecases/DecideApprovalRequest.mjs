/**
 * DecideApprovalRequest: an approver's press on the card, after the notification
 * action door verified the device's proof. The actor is what the proof proved
 * (device, its owner, the key, whether it was the biometric key); the decision is
 * exactly what the device signed.
 *
 * `proofFor(actionId)` tells the door what the press must prove before it gets
 * here: context `approval:decide`, the request as subject, and the biometric key
 * on a high tier, except for a deny, which needs only the device key on any tier.
 *
 * Answers `{ok: true, status}` or `{ok: false, code}`: ACTION_INVALID,
 * REQUEST_UNKNOWN, UNKNOWN_TYPE, REQUEST_EXPIRED, ALREADY_DECIDED, NOT_AN_APPROVER,
 * BIOMETRIC_REQUIRED, DECISION_MISMATCH, TERMS_INVALID, TERMS_NOT_ALLOWED,
 * MESSAGE_REQUIRED, MESSAGE_NOT_ALLOWED, MESSAGE_INVALID.
 *
 * @module approvals/application/usecases/DecideApprovalRequest
 */
import { ApprovalError } from '../../domain/ApprovalError.mjs';
import { APPROVAL_PROOF_CONTEXT, parseApprovalAction, proofStrengthFor } from '../../domain/ApprovalActions.mjs';

export class DecideApprovalRequest {
  #store; #config; #steps; #locks;

  constructor({ store, config, steps, locks }) {
    if (!store || !config || !steps || !locks) throw new TypeError('DecideApprovalRequest requires store, config, steps and locks');
    this.#store = store; this.#config = config; this.#steps = steps; this.#locks = locks;
  }

  /**
   * What a press on this action must prove. A deny needs only the device key,
   * whatever the type. An unknown request or type asks for the biometric key, the
   * strictest, unless the press is a deny, so a guess cannot learn which is weaker.
   * @returns {Promise<{context: string, subject: string, needs: 'device'|'biometric'}|null>}
   */
  async proofFor(actionId) {
    const action = parseApprovalAction(actionId);
    if (!action) return null;
    if (action.via === 'deny') return { context: APPROVAL_PROOF_CONTEXT, subject: action.requestId, needs: proofStrengthFor(action, null) };
    const request = await this.#store.get(action.requestId);
    const type = request ? this.#config.current().types.get(request.typeId) : null;
    return { context: APPROVAL_PROOF_CONTEXT, subject: action.requestId, needs: proofStrengthFor(action, type) };
  }

  /**
   * @param {{actionId: string, decision: {decision: string, terms?: unknown, message?: string|null},
   *   actor: {deviceId: string, userId: string|null, keyId: string, biometric: boolean}}} input
   */
  async execute({ actionId, decision, actor }) {
    const action = parseApprovalAction(actionId);
    if (!action) return { ok: false, code: 'ACTION_INVALID' };
    return this.#locks.run(action.requestId, async () => {
      const request = await this.#store.get(action.requestId);
      if (!request) return { ok: false, code: 'REQUEST_UNKNOWN' };
      const type = this.#config.current().types.get(request.typeId);
      if (!type) return { ok: false, code: 'UNKNOWN_TYPE' };
      const clock = this.#steps.clock;
      const nowMs = clock.nowMs();

      const expired = request.expire(type, nowMs, clock.timezone());
      if (expired) {
        await this.#store.save(expired);
        await this.#steps.record('expiry', expired, { outcome: expired.status });
        await this.#steps.closed(expired, type);
        return { ok: false, code: 'REQUEST_EXPIRED' };
      }

      let decided;
      try {
        decided = request.decide({
          type, actor, via: action.via, presetId: action.presetId, decision: decision ?? {}, nowMs, timezone: clock.timezone(),
        });
      } catch (error) {
        if (!(error instanceof ApprovalError)) throw error;
        await this.#steps.record('decision-refused', request, { userId: actor?.userId ?? null, deviceId: actor?.deviceId ?? null, code: error.code });
        return { ok: false, code: error.code };
      }
      await this.#store.save(decided);
      const last = decided.decisions[decided.decisions.length - 1];
      await this.#steps.record('decision', decided, {
        userId: last.userId, deviceId: last.deviceId, keyId: last.keyId, biometric: last.biometric,
        decision: last.decision, terms: last.terms, messageLength: last.messageLength, outcome: decided.status,
      });
      if (!decided.open) await this.#steps.closed(decided, type);
      return { ok: true, status: decided.status };
    });
  }
}

export default DecideApprovalRequest;
