/**
 * IGrantPublisher: a request type's grant as State Gates evidence, one slot per
 * (claim type, subject): true until validUntil while granted, false otherwise.
 *
 * @module approvals/application/ports/IGrantPublisher
 */
export class IGrantPublisher {
  /**
   * @param {{claimType: string, subjectId: string, value: boolean, nowMs: number, validUntil?: number|null,
   *   actor?: {id: string, roles: string[]}|null, evidenceRef?: string|null}} _grant
   */
  async publish(_grant) { throw new Error('IGrantPublisher.publish must be implemented'); }

  /**
   * Why a grant of this type would not reach its entitlement (no gate of the
   * entitlement reads the claim type from approvals in the active policy), or
   * null when it would.
   * @param {{claimType: string, entitlement: string}} _type
   * @returns {Promise<string|null>}
   */
  async refusal(_type) { throw new Error('IGrantPublisher.refusal must be implemented'); }
}
export default IGrantPublisher;
