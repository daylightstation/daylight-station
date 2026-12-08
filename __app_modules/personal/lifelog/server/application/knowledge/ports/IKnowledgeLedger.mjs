/** IKnowledgeLedger boundary. @interface */
export class IKnowledgeLedger {
  async prepare(_args) { throw new Error('IKnowledgeLedger.prepare must be implemented'); }
  async complete(_args) { throw new Error('IKnowledgeLedger.complete must be implemented'); }
  /**
   * @param {{username:string,all?:boolean}} _args - `all` reads the whole history instead of the recent window.
   * @returns {Promise<{events:object[],transactions:object[],committed:{eventId:string,files:object}|null,tailRepairBytes:number,tailRepairs:object[]}>}
   *   Each transaction's `prepare.before.files` and `prepare.after.files` are complete images; `committed` is the image after the last completed transaction. History is read-only.
   */
  async read(_args) { throw new Error('IKnowledgeLedger.read must be implemented'); }
  async repair(_args) { throw new Error('IKnowledgeLedger.repair must be implemented'); }
}
export default IKnowledgeLedger;
