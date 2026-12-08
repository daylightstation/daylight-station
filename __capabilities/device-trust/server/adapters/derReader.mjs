/**
 * derReader: the little of ASN.1 DER that reading an Android key attestation
 * needs. Node's X509Certificate verifies signatures but does not expose a
 * certificate's private extensions, so the KeyDescription extension
 * (1.3.6.1.4.1.11129.2.1.17) is read here. Every read checks its bounds and
 * throws a DerError on anything malformed.
 *
 * @module device-trust/adapters/derReader
 */

export class DerError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DerError';
  }
}

export const TAG_CLASS = Object.freeze({ universal: 0, application: 1, context: 2, private: 3 });
export const UNIVERSAL = Object.freeze({
  BOOLEAN: 1, INTEGER: 2, BIT_STRING: 3, OCTET_STRING: 4, NULL: 5, OID: 6, ENUMERATED: 10, SEQUENCE: 16, SET: 17,
});

const MAX_LENGTH_BYTES = 4;

/**
 * One TLV at `offset` of `buf`.
 * @returns {{tagClass: number, constructed: boolean, tag: number, start: number, valueStart: number, end: number, value: Buffer}}
 */
export function readTlv(buf, offset = 0) {
  let at = offset;
  const need = (n) => { if (at + n > buf.length) throw new DerError('DER runs past its buffer'); };
  need(1);
  const first = buf[at++];
  const tagClass = first >> 6;
  const constructed = (first & 0x20) !== 0;
  let tag = first & 0x1f;
  if (tag === 0x1f) {
    tag = 0;
    for (let i = 0; ; i++) {
      if (i > 4) throw new DerError('DER tag number is too long');
      need(1);
      const b = buf[at++];
      tag = (tag * 128) + (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
  }
  need(1);
  let length = buf[at++];
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > MAX_LENGTH_BYTES) throw new DerError('DER length form is not supported');
    need(count);
    length = 0;
    for (let i = 0; i < count; i++) length = (length * 256) + buf[at++];
  }
  need(length);
  return { tagClass, constructed, tag, start: offset, valueStart: at, end: at + length, value: buf.subarray(at, at + length) };
}

/** The TLVs inside a constructed TLV's value, in order. */
export function children(tlv) {
  if (!tlv.constructed) throw new DerError('DER value is not constructed');
  const out = [];
  let at = 0;
  while (at < tlv.value.length) {
    const child = readTlv(tlv.value, at);
    out.push(child);
    at = child.end;
  }
  return out;
}

export function isUniversal(tlv, tag) {
  return tlv.tagClass === TAG_CLASS.universal && tlv.tag === tag;
}

function expectUniversal(tlv, tag, name) {
  if (!isUniversal(tlv, tag)) throw new DerError(`DER ${name} expected`);
  return tlv;
}

/** An INTEGER or ENUMERATED as a Number; throws past 2^53. */
export function readInteger(tlv) {
  if (!(isUniversal(tlv, UNIVERSAL.INTEGER) || isUniversal(tlv, UNIVERSAL.ENUMERATED))) throw new DerError('DER INTEGER expected');
  const bytes = tlv.value;
  if (bytes.length === 0) throw new DerError('DER INTEGER is empty');
  if (bytes.length > 7) throw new DerError('DER INTEGER is too large');
  // Two's complement: a negative number starts from -1.
  let value = (bytes[0] & 0x80) ? -1 : 0;
  for (const b of bytes) value = (value * 256) + b;
  return value;
}

export function readOctets(tlv) {
  return Buffer.from(expectUniversal(tlv, UNIVERSAL.OCTET_STRING, 'OCTET STRING').value);
}

export function readBoolean(tlv) {
  const v = expectUniversal(tlv, UNIVERSAL.BOOLEAN, 'BOOLEAN').value;
  if (v.length !== 1) throw new DerError('DER BOOLEAN must be one byte');
  return v[0] !== 0;
}

/** An OBJECT IDENTIFIER in dotted form. */
export function readOid(tlv) {
  const bytes = expectUniversal(tlv, UNIVERSAL.OID, 'OBJECT IDENTIFIER').value;
  if (!bytes.length) throw new DerError('DER OBJECT IDENTIFIER is empty');
  const parts = [];
  let value = 0;
  for (const b of bytes) {
    value = (value * 128) + (b & 0x7f);
    if ((b & 0x80) === 0) { parts.push(value); value = 0; }
  }
  const first = parts.shift();
  const head = first < 80 ? [Math.floor(first / 40), first % 40] : [2, first - 80];
  return [...head, ...parts].join('.');
}

/** The unique child of a SEQUENCE/SET that is the context tag [n], unwrapped (EXPLICIT). */
export function explicitField(fields, n) {
  const hit = fields.find((f) => f.tagClass === TAG_CLASS.context && f.tag === n);
  if (!hit) return null;
  const inner = children(hit);
  if (inner.length !== 1) throw new DerError(`DER [${n}] must hold one value`);
  return inner[0];
}
