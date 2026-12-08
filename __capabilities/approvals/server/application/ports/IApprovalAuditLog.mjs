/**
 * IApprovalAuditLog: one append-only row per raise, notify, decision, escalation,
 * expiry and grant publication. Rows carry no message text, nonce or signature.
 *
 * @module approvals/application/ports/IApprovalAuditLog
 */
export class IApprovalAuditLog {
  /** @param {{at: number, verb: string, requestId: string}} _row */
  async append(_row) { throw new Error('IApprovalAuditLog.append must be implemented'); }
}
export default IApprovalAuditLog;
