/**
 * ApprovalActionHandler: the approvals end of the backend's notification action
 * door (its INotificationActionHandler shape: matches, requiredProof, handle).
 * It claims `APPROVAL_` action ids.
 *
 * `requiredProof(press)` tells the door what the press must prove before the
 * handler sees it: an `approval:decide` statement about the request, over the
 * decision the body carries, by the device key (low tier) or the biometric key
 * (high tier). `handle(press)` gets the proven actor and decides.
 *
 * @module approvals/adapters/ApprovalActionHandler
 */
import { APPROVAL_ACTION_PREFIX } from '../domain/ApprovalActions.mjs';

export class ApprovalActionHandler {
  #decide;

  /** @param {{decide: {proofFor: Function, execute: Function}}} deps - DecideApprovalRequest */
  constructor({ decide }) {
    if (!decide?.proofFor || !decide?.execute) throw new TypeError('ApprovalActionHandler requires decide');
    this.#decide = decide;
  }

  matches(actionId) {
    return typeof actionId === 'string' && actionId.startsWith(APPROVAL_ACTION_PREFIX);
  }

  /**
   * @param {{actionId: string, decision?: Object|null}} press
   * @returns {Promise<{context: string, subject: string, needs: 'device'|'biometric', decision: Object}|null>}
   */
  async requiredProof(press) {
    const proof = await this.#decide.proofFor(press.actionId);
    return proof ? { ...proof, decision: press.decision ?? {} } : null;
  }

  /** @param {{actionId: string, decision?: Object|null, actor?: Object}} press */
  async handle(press) {
    if (!press.actor) return { ok: false, code: 'PROOF_REQUIRED' };
    return this.#decide.execute({ actionId: press.actionId, decision: press.decision ?? {}, actor: press.actor });
  }
}

export default ApprovalActionHandler;
