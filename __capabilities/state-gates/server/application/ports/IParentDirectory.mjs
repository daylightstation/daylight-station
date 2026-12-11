/** Which household members are parents (the people the parent code stands for). */
export class IParentDirectory {
  /** @returns {Promise<string[]>} user ids */
  async parentIds(_householdId) { throw new Error('IParentDirectory.parentIds must be implemented'); }
}
export default IParentDirectory;
