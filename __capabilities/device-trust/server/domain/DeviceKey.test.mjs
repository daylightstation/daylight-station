import { describe, expect, it } from 'vitest';
import { DeviceKey, DeviceKeyError } from './DeviceKey.mjs';

const props = (over = {}) => ({
  deviceId: 'phone', keyId: 'device-1', purpose: 'device', publicKeySpki: 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE',
  attestation: { securityLevel: 'StrongBox', verifiedBoot: 'Verified', packageName: 'p', signerDigest: 'aa', userAuth: 'none' },
  enrolledAt: '2026-12-08T10:00:00.000Z', ...over,
});

describe('DeviceKey', () => {
  it('starts pending and becomes active only by confirm', () => {
    const key = new DeviceKey(props());
    expect(key.status).toBe('pending');
    expect(key.active).toBe(false);
    const active = key.confirm({ by: 'owner', at: '2026-12-08T10:01:00.000Z' });
    expect(active.active).toBe(true);
    expect(active.confirmedBy).toBe('owner');
    expect(key.status).toBe('pending');
  });

  it('cannot confirm twice or confirm a revoked key', () => {
    const active = new DeviceKey(props()).confirm({ by: 'owner', at: '2026-12-08T10:01:00.000Z' });
    expect(() => active.confirm({ by: 'owner', at: '2026-12-08T10:02:00.000Z' })).toThrow(DeviceKeyError);
    const revoked = active.revoke({ by: 'owner', at: '2026-12-08T10:03:00.000Z' });
    expect(() => revoked.confirm({ by: 'owner', at: '2026-12-08T10:04:00.000Z' })).toThrow(DeviceKeyError);
    expect(() => revoked.revoke({ by: 'owner', at: '2026-12-08T10:04:00.000Z' })).toThrow(DeviceKeyError);
  });

  it('a biometric key satisfies device and biometric; a device key only device', () => {
    expect(new DeviceKey(props({ purpose: 'biometric' })).satisfies('device')).toBe(true);
    expect(new DeviceKey(props({ purpose: 'biometric' })).satisfies('biometric')).toBe(true);
    expect(new DeviceKey(props()).satisfies('biometric')).toBe(false);
  });

  it('refuses a software key, a bad id and an unknown purpose', () => {
    expect(() => new DeviceKey(props({ attestation: { securityLevel: 'Software' } }))).toThrow(/hardware/);
    expect(() => new DeviceKey(props({ keyId: 'a b' }))).toThrow(/keyId/);
    expect(() => new DeviceKey(props({ purpose: 'root' }))).toThrow(/purpose/);
  });

  it('a summary holds no key material', () => {
    const summary = new DeviceKey(props()).summary();
    expect(JSON.stringify(summary)).not.toContain('MFkw');
    expect(summary).toMatchObject({ deviceId: 'phone', keyId: 'device-1', status: 'pending', securityLevel: 'StrongBox' });
  });
});
