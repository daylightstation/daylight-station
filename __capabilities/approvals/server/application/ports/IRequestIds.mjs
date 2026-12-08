/**
 * IRequestIds: new request ids, `apr-` and 16 lower-case letters and digits.
 *
 * @module approvals/application/ports/IRequestIds
 */
export class IRequestIds {
  /** @returns {string} */
  next() { throw new Error('IRequestIds.next must be implemented'); }
}
export default IRequestIds;
