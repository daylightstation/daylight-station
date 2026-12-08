/**
 * NodeEcdsaSignatureVerifier: ISignatureVerifier with node:crypto. The key is an
 * EC P-256 SPKI (what Android Keystore exports), the signature DER (what
 * SHA256withECDSA gives), both base64url.
 *
 * @module device-trust/adapters/NodeEcdsaSignatureVerifier
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { ISignatureVerifier } from '../application/ports/ISignatureVerifier.mjs';

const fromBase64url = (text) => Buffer.from(String(text).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export class NodeEcdsaSignatureVerifier extends ISignatureVerifier {
  verify({ publicKeySpki, text, signature }) {
    try {
      const key = createPublicKey({ key: fromBase64url(publicKeySpki), format: 'der', type: 'spki' });
      if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return false;
      return cryptoVerify('sha256', Buffer.from(text, 'utf8'), { key, dsaEncoding: 'der' }, fromBase64url(signature));
    } catch {
      return false;
    }
  }
}

export default NodeEcdsaSignatureVerifier;
