/**
 * IApprovalStore: the requests, open ones and recently closed ones.
 *
 * @module approvals/application/ports/IApprovalStore
 */
export class IApprovalStore {
  /** @returns {Promise<import('../../domain/ApprovalRequest.mjs').ApprovalRequest[]>} */
  async list() { throw new Error('IApprovalStore.list must be implemented'); }

  /** @returns {Promise<import('../../domain/ApprovalRequest.mjs').ApprovalRequest|null>} */
  async get(_requestId) { throw new Error('IApprovalStore.get must be implemented'); }

  /** Writes the request over its previous version. */
  async save(_request) { throw new Error('IApprovalStore.save must be implemented'); }
}
export default IApprovalStore;
