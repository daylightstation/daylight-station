/**
 * The phones each parent has enrolled for parent presence: a device and the
 * device-trust biometric key it signed with when the parent enrolled it (after
 * a right parent code on a kiosk). Only these sign a presence approval.
 */
export class IParentPhoneEnrolments {
  /** @returns {Promise<{deviceId: string, keyId: string, enrolledAt: number}[]>} */
  async list(_householdId, _subjectId) { throw new Error('IParentPhoneEnrolments.list is not implemented'); }
  /** Adds (or refreshes) one phone for the parent. */
  async add(_householdId, _record) { throw new Error('IParentPhoneEnrolments.add is not implemented'); }
}

export default IParentPhoneEnrolments;
