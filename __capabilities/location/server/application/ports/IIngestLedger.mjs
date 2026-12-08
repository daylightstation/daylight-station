/**
 * IIngestLedger: which batches and events each user's phone has already sent,
 * so a resent batch never runs its live effects twice.
 *
 * A user's ledger is `{batches: {<batchId>: {receivedAt, live, stored}}, events: {<eventId>: receivedAt}}`.
 * `load` throws when the ledger exists but cannot be read; an absent ledger is empty.
 *
 * @module location/application/ports/IIngestLedger
 */
export class IIngestLedger {
  /**
   * @param {string} _user
   * @returns {{batches: Object, events: Object}}
   */
  load(_user) { throw new Error('IIngestLedger.load must be implemented'); }

  /**
   * Replace the user's ledger. Throws when it could not be written.
   * @param {string} _user
   * @param {{batches: Object, events: Object}} _ledger
   */
  save(_user, _ledger) { throw new Error('IIngestLedger.save must be implemented'); }
}
export default IIngestLedger;
