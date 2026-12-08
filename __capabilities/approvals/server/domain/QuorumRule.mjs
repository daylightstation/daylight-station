/**
 * QuorumRule: who is asked, when, and how many approvals close a request.
 *
 * - `approvers` is ordered. At the raise the first `quorum` approvers are asked
 *   (one by default; with a two-person rule both at once).
 * - With `escalateAfterMs`, step k (k >= 1) asks the next approver at
 *   raisedAt + k × escalateAfterMs, until everyone has been asked. Without it,
 *   every approver is asked at the raise.
 * - A deny by anyone asked ends the request; `quorum` approvals by different
 *   approvers grant it.
 *
 * @module approvals/domain/QuorumRule
 */
import { ApprovalError } from './ApprovalError.mjs';

export class QuorumRule {
  /** @param {{approvers: string[], quorum?: number, escalateAfterMs?: number|null}} props */
  constructor({ approvers, quorum = 1, escalateAfterMs = null }) {
    if (!Array.isArray(approvers) || !approvers.length || approvers.some((id) => typeof id !== 'string' || !id)) {
      throw new ApprovalError('QUORUM_INVALID', 'approvers must be a non-empty list of users');
    }
    if (new Set(approvers).size !== approvers.length) throw new ApprovalError('QUORUM_INVALID', 'approvers repeat a user');
    if (!Number.isInteger(quorum) || quorum < 1 || quorum > approvers.length) {
      throw new ApprovalError('QUORUM_INVALID', `quorum must be 1-${approvers.length}`);
    }
    if (escalateAfterMs != null && (!Number.isInteger(escalateAfterMs) || escalateAfterMs < 1000)) {
      throw new ApprovalError('QUORUM_INVALID', 'escalation step must be at least a second');
    }
    this.approvers = Object.freeze([...approvers]);
    this.quorum = quorum;
    this.escalateAfterMs = escalateAfterMs;
    Object.freeze(this);
  }

  /** The approvers who should have been asked by nowMs, in order. */
  dueAt(raisedAtMs, nowMs) {
    if (this.escalateAfterMs == null) return [...this.approvers];
    const steps = Math.max(0, Math.floor((nowMs - raisedAtMs) / this.escalateAfterMs));
    return this.approvers.slice(0, Math.min(this.approvers.length, this.quorum + steps));
  }

  /** When the next approver is asked, or null when everyone already is. */
  nextStepAt(raisedAtMs, nowMs) {
    if (this.escalateAfterMs == null) return null;
    const asked = this.dueAt(raisedAtMs, nowMs).length;
    if (asked >= this.approvers.length) return null;
    return raisedAtMs + (asked - this.quorum + 1) * this.escalateAfterMs;
  }

  /**
   * 'denied' when anyone denied, 'granted' at quorum distinct approvals, else null.
   * @param {{userId: string, decision: 'approve'|'deny'}[]} decisions
   */
  outcome(decisions) {
    if (decisions.some((d) => d.decision === 'deny')) return 'denied';
    const approvers = new Set(decisions.filter((d) => d.decision === 'approve').map((d) => d.userId));
    return approvers.size >= this.quorum ? 'granted' : null;
  }
}

export default QuorumRule;
