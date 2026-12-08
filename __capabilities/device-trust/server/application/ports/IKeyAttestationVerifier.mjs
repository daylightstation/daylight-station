/**
 * IKeyAttestationVerifier: reads an Android key attestation chain.
 *
 * `verify(chain)` checks that every certificate is signed by the next and that the
 * last one carries a pinned root key, then answers the facts of the leaf's
 * KeyDescription (their shape: ProofPolicy.attestationRefusal). It decides nothing
 * about this household: the use case holds the facts against config.
 *
 * @module device-trust/application/ports/IKeyAttestationVerifier
 */
export class IKeyAttestationVerifier {
  /**
   * @param {string[]} _chain - base64 DER certificates, leaf first
   * @returns {Promise<{ok: true, facts: Object}|{ok: false, reason: string}>}
   */
  async verify(_chain) { throw new Error('IKeyAttestationVerifier.verify must be implemented'); }
}
export default IKeyAttestationVerifier;
