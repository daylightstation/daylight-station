/** Which household members are parents (the people the parent code stands for). */
export class IParentDirectory {
  /** @returns {Promise<string[]>} every household member's user id */
  async memberIds(_householdId) { throw new Error('IParentDirectory.memberIds must be implemented'); }
  /** @returns {Promise<string[]>} user ids */
  async parentIds(_householdId) { throw new Error('IParentDirectory.parentIds must be implemented'); }
}
export default IParentDirectory;
