/**
 * IApprovalNotifier: puts the approval card on one approver device, takes cards
 * away when the request closes, and tells the requester how it ended.
 *
 * @module approvals/application/ports/IApprovalNotifier
 */
export class IApprovalNotifier {
  /**
   * @param {{request: Object, type: Object, userId: string, deviceId: string,
   *   challenge: {id: string, nonce: string}, subjectName: string}} _card
   * @returns {Promise<{delivered: boolean, transport: string|null}>}
   */
  async notifyApprover(_card) { throw new Error('IApprovalNotifier.notifyApprover must be implemented'); }

  /** Removes the request's card from an approver's devices. @param {{userId: string, requestId: string}} _input */
  async dismiss(_input) { throw new Error('IApprovalNotifier.dismiss must be implemented'); }

  /**
   * Tells the requester (bus topic `approvals`).
   * @param {{requestId: string, typeId: string, subjectId: string, deviceId: string, status: string,
   *   terms: Object|null, validUntil: number|null, message: string|null}} _outcome
   */
  announce(_outcome) { throw new Error('IApprovalNotifier.announce must be implemented'); }
}
export default IApprovalNotifier;
