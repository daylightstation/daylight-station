import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from './device-keys.cli.mjs';

const sink = () => { let text = ''; return { write: (s) => { text += s; }, get text() { return text; } }; };

const KEYS = `devices:
  phone:
    keys:
      device-1:
        purpose: device
        status: active
        publicKeySpki: MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEold
        attestation: { securityLevel: StrongBox, verifiedBoot: Verified, packageName: p, signerDigest: d, userAuth: none }
        enrolledAt: '2026-12-01T10:00:00.000Z'
        confirmedAt: '2026-12-01T10:05:00.000Z'
        confirmedBy: kc
      device-2:
        purpose: device
        status: pending
        publicKeySpki: MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEnew
        attestation: { securityLevel: StrongBox, verifiedBoot: Verified, packageName: p, signerDigest: d, userAuth: none }
        enrolledAt: '2026-12-08T10:00:00.000Z'
`;

describe('device-keys CLI', () => {
  let dir;
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = null; });

  it('lists, confirms (replacing the older key) and revokes, printing no key material', async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'device-keys-'));
    writeFileSync(path.join(dir, 'keys.yml'), KEYS);
    const keys = path.join(dir, 'keys');
    const out = sink(); const err = sink();
    expect(await run(['list', '--keys', keys], { out, err, env: {} })).toBe(0);
    expect(out.text).toMatch(/device-2\s+device\s+pending/);
    expect(out.text).not.toContain('MFkw');

    const confirmed = sink();
    expect(await run(['confirm', 'phone', 'device-2', '--keys', keys, '--by', 'kc'], { out: confirmed, err, env: {} })).toBe(0);
    expect(confirmed.text).toMatch(/device-2\s+device\s+active/);
    expect(confirmed.text).toContain('replaced: device-1');

    const revoked = sink();
    expect(await run(['revoke', 'phone', 'device-2', '--keys', keys, '--reason', 'lost'], { out: revoked, err, env: {} })).toBe(0);
    expect(revoked.text).toMatch(/revoked.*\(lost\)/);

    const again = sink();
    expect(await run(['revoke', 'phone', 'device-2', '--keys', keys], { out: sink(), err: again, env: {} })).toBe(1);
    expect(again.text).toContain('KEY_ALREADY_REVOKED');
  });

  it('prints usage for an unknown command and needs a data directory', async () => {
    const err = sink();
    expect(await run(['wipe'], { out: sink(), err, env: {} })).toBe(2);
    expect(err.text).toContain('usage');
    const noData = sink();
    expect(await run(['list'], { out: sink(), err: noData, env: {} })).toBe(2);
  });
});
