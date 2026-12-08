/**
 * AndroidKeyAttestationVerifier: IKeyAttestationVerifier for Android Keystore
 * key attestation (https://source.android.com/docs/security/features/keystore/attestation).
 *
 * The chain (base64 DER, leaf first, root last, as KeyStore.getCertificateChain
 * gives it) must verify certificate by certificate, and the last one must carry a
 * pinned root's public key. Then the leaf's KeyDescription extension is read
 * (derReader) into the facts ProofPolicy.attestationRefusal judges.
 *
 * Not checked: certificate validity dates (attested leaves carry placeholder dates
 * on many devices) and Google's revocation list. Owner confirmation of each key is
 * the control behind both (spec 7.2).
 *
 * @module device-trust/adapters/AndroidKeyAttestationVerifier
 */
import { X509Certificate } from 'node:crypto';
import { IKeyAttestationVerifier } from '../application/ports/IKeyAttestationVerifier.mjs';
import { GOOGLE_ATTESTATION_ROOTS } from './googleAttestationRoots.mjs';
import {
  readTlv, children, readInteger, readOctets, readBoolean, readOid, explicitField,
  isUniversal, UNIVERSAL, TAG_CLASS, DerError,
} from './derReader.mjs';

export const KEY_DESCRIPTION_OID = '1.3.6.1.4.1.11129.2.1.17';

const SECURITY_LEVELS = ['Software', 'TrustedEnvironment', 'StrongBox'];
const BOOT_STATES = ['Verified', 'SelfSigned', 'Unverified', 'Failed'];
const TAG = Object.freeze({
  purpose: 1, noAuthRequired: 503, userAuthType: 504, authTimeout: 505, rootOfTrust: 704, attestationApplicationId: 709,
});

const base64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const spkiOf = (cert) => cert.publicKey.export({ type: 'spki', format: 'der' });
const fromBase64 = (text) => Buffer.from(String(text).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** The extnValue bytes of the extension with this OID in a DER certificate, or null. */
export function certificateExtension(der, oid) {
  const certificate = readTlv(der);
  const tbs = children(certificate)[0];
  const fields = children(tbs);
  const wrapped = fields.find((f) => f.tagClass === TAG_CLASS.context && f.tag === 3);
  if (!wrapped) return null;
  for (const extension of children(children(wrapped)[0])) {
    const parts = children(extension);
    if (readOid(parts[0]) !== oid) continue;
    const valueTlv = parts[parts.length - 1];
    return readOctets(valueTlv);
  }
  return null;
}

function authorizationList(tlv) {
  if (!isUniversal(tlv, UNIVERSAL.SEQUENCE)) throw new DerError('AuthorizationList is not a SEQUENCE');
  const fields = children(tlv);
  const field = (n) => explicitField(fields, n);
  const purposeSet = field(TAG.purpose);
  const timeout = field(TAG.authTimeout);
  const authType = field(TAG.userAuthType);
  return {
    purposes: purposeSet ? children(purposeSet).map(readInteger) : null,
    noAuthRequired: field(TAG.noAuthRequired) != null,
    userAuthType: authType ? readInteger(authType) : null,
    authTimeout: timeout ? readInteger(timeout) : null,
    rootOfTrust: field(TAG.rootOfTrust),
    attestationApplicationId: field(TAG.attestationApplicationId),
  };
}

function readRootOfTrust(tlv) {
  if (!tlv) return null;
  const parts = children(tlv);
  // verifiedBootKey, deviceLocked, verifiedBootState[, verifiedBootHash]
  readBoolean(parts[1]);
  return BOOT_STATES[readInteger(parts[2])] ?? null;
}

function readApplicationId(tlv) {
  if (!tlv) return { packageNames: [], signerDigests: [] };
  const inner = readTlv(readOctets(tlv));
  const [packageInfos, signatureDigests] = children(inner);
  return {
    packageNames: children(packageInfos).map((info) => readOctets(children(info)[0]).toString('utf8')),
    signerDigests: children(signatureDigests).map((digest) => readOctets(digest).toString('hex')),
  };
}

/** The facts of a KeyDescription extension's value. */
export function readKeyDescription(bytes) {
  const parts = children(readTlv(bytes));
  if (parts.length < 8) throw new DerError('KeyDescription is short');
  const attestationSecurityLevel = SECURITY_LEVELS[readInteger(parts[1])] ?? null;
  const challenge = readOctets(parts[4]);
  const software = authorizationList(parts[6]);
  const hardware = authorizationList(parts[7]);
  const application = readApplicationId(hardware.attestationApplicationId ?? software.attestationApplicationId);
  return {
    attestationVersion: readInteger(parts[0]),
    attestationSecurityLevel,
    keymasterSecurityLevel: SECURITY_LEVELS[readInteger(parts[3])] ?? null,
    challenge: base64url(challenge),
    // What the secure hardware enforces is what counts.
    purposes: hardware.purposes ?? [],
    noAuthRequired: hardware.noAuthRequired,
    userAuthType: hardware.userAuthType,
    authTimeout: hardware.authTimeout,
    verifiedBootState: readRootOfTrust(hardware.rootOfTrust),
    packageNames: application.packageNames,
    signerDigests: application.signerDigests,
  };
}

export class AndroidKeyAttestationVerifier extends IKeyAttestationVerifier {
  #pinned;

  /** @param {{roots?: string[]}} [deps] - PEM roots; Google's by default (tests pass their own) */
  constructor({ roots = GOOGLE_ATTESTATION_ROOTS } = {}) {
    super();
    this.#pinned = new Set(roots.map((pem) => spkiOf(new X509Certificate(pem)).toString('base64')));
    if (!this.#pinned.size) throw new TypeError('AndroidKeyAttestationVerifier needs at least one root');
  }

  async verify(chain) {
    let ders;
    let certs;
    try {
      ders = chain.map(fromBase64);
      certs = ders.map((der) => new X509Certificate(der));
    } catch {
      return { ok: false, reason: 'chain_unreadable' };
    }
    if (certs.length < 2) return { ok: false, reason: 'chain_short' };
    for (let i = 0; i < certs.length - 1; i++) {
      let signed = false;
      try { signed = certs[i].verify(certs[i + 1].publicKey); } catch { signed = false; }
      if (!signed) return { ok: false, reason: 'chain_broken' };
    }
    const root = certs[certs.length - 1];
    if (!this.#pinned.has(spkiOf(root).toString('base64'))) return { ok: false, reason: 'root_not_pinned' };
    try {
      const extension = certificateExtension(ders[0], KEY_DESCRIPTION_OID);
      if (!extension) return { ok: false, reason: 'no_key_description' };
      const facts = readKeyDescription(extension);
      return { ok: true, facts: { ...facts, leafPublicKeySpki: base64url(spkiOf(certs[0])) } };
    } catch (error) {
      return { ok: false, reason: error instanceof DerError ? 'key_description_malformed' : 'key_description_unreadable' };
    }
  }
}

export default AndroidKeyAttestationVerifier;
