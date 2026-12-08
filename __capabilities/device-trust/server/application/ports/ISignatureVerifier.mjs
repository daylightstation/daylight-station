/**
 * ISignatureVerifier: does this ECDSA P-256 / SHA-256 signature (DER, base64url)
 * by this public key (SPKI DER, base64url) sign this text (UTF-8)? False for
 * anything malformed; never throws.
 *
 * @module device-trust/application/ports/ISignatureVerifier
 */
export class ISignatureVerifier {
  /**
   * @param {{publicKeySpki: string, text: string, signature: string}} _input
   * @returns {boolean}
   */
  verify(_input) { throw new Error('ISignatureVerifier.verify must be implemented'); }
}
export default ISignatureVerifier;
