import { describe, expect, it } from 'vitest';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildProofStatement, canonicalJson, decisionDigest, PROOF_VERSION } from './ProofStatement.mjs';

const fixture = JSON.parse(readFileSync(new URL('../../../../shared/contracts/fixtures/proof-statement.json', import.meta.url), 'utf8'));

describe('ProofStatement against the shared fixture', () => {
  it.each(fixture.canonical.map((c) => [c.json, c.value]))('canonical JSON %s', (json, value) => {
    expect(canonicalJson(value)).toBe(json);
  });

  it.each(fixture.cases.map((c) => [c.name, c]))('%s: digest and statement bytes', (_name, c) => {
    const digest = decisionDigest(c.input.decision);
    expect(digest).toBe(c.digest);
    expect(buildProofStatement({ ...c.input, digest })).toBe(c.statement);
  });

  it('the fixture signature verifies over its statement', () => {
    const { publicKeySpki, signature, statementOf } = fixture.signature;
    const key = createPublicKey({ key: Buffer.from(publicKeySpki, 'base64url'), format: 'der', type: 'spki' });
    const ok = verify('sha256', Buffer.from(fixture.cases[statementOf].statement, 'utf8'), { key, dsaEncoding: 'der' }, Buffer.from(signature, 'base64url'));
    expect(ok).toBe(true);
  });
});

describe('buildProofStatement', () => {
  const base = {
    deviceId: 'phone', keyId: 'k1', context: 'nfc:tap', subject: 'tap-1',
    digest: decisionDigest(null), nonce: 'abc', signedAt: '2026-12-08T10:00:00Z',
  };

  it('is eight lines, the version first, no trailing newline', () => {
    const text = buildProofStatement(base);
    expect(text.split('\n')).toHaveLength(8);
    expect(text.startsWith(`${PROOF_VERSION}\n`)).toBe(true);
    expect(text.endsWith('\n')).toBe(false);
  });

  it('refuses a field with a newline, an unknown context and a time without an offset', () => {
    expect(() => buildProofStatement({ ...base, subject: 'a\nb' })).toThrow(/subject/);
    expect(() => buildProofStatement({ ...base, context: 'approve' })).toThrow(/context/);
    expect(() => buildProofStatement({ ...base, signedAt: '2026-12-08T10:00:00' })).toThrow(/signedAt/);
  });

  it('a decision with absent fields digests as the same decision with nulls', () => {
    expect(decisionDigest({ decision: 'deny' })).toBe(decisionDigest({ decision: 'deny', terms: null, message: null }));
    expect(decisionDigest({ decision: 'deny' })).not.toBe(decisionDigest(null));
  });

  it('canonical JSON refuses what two sides could write differently', () => {
    expect(() => canonicalJson(1.5)).toThrow();
    expect(() => canonicalJson({ a: () => 1 })).toThrow();
  });
});
