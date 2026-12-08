/**
 * IPresenceWitness: an independent tracker on the same phone, read only to
 * tell "still at home" apart from "the source stopped". Used by the gap check.
 *
 * @module location/application/ports/IPresenceWitness
 */
export class IPresenceWitness {
  /**
   * When the witness last saw the user move (a state change or a new position).
   * @param {{user: string}} _query
   * @returns {Promise<{kind: 'moved', movedAt: string|null} | {kind: 'none'} | {kind: 'unknown'}>}
   *   `none`: no witness is configured for the user; `unknown`: it could not be read.
   */
  async lastMovedAt(_query) { throw new Error('IPresenceWitness.lastMovedAt must be implemented'); }
}
export default IPresenceWitness;
