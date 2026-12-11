/**
 * How the phone method asks: an approval request the parent alone decides, on
 * their own phone, with the device-trust biometric key (the approvals
 * capability, type with `approvers: subject`, `grant: handoff`, `tier: high`).
 */
export class IParentPhoneApprovals {
  /** @returns {Promise<{ok: true, requestId: string, expiresAt: number}|{ok: false, code: string}>} */
  async raise(_input) { throw new Error('IParentPhoneApprovals.raise is not implemented'); }
  /** The parent's devices that can sign with a biometric key. @returns {Promise<string[]>} */
  async devicesFor(_subjectId) { throw new Error('IParentPhoneApprovals.devicesFor is not implemented'); }
}

export default IParentPhoneApprovals;
