import { describe, it, expect } from 'vitest';
import { ConfigViewerDirectory } from './ConfigViewerDirectory.mjs';

// ConfigService.getDeviceConfig(deviceId) answers the devices.yml entry or null.
const cs = { getDeviceConfig: (id) => (id === 'phone' ? { owner: 'kc' } : id === 'living-room' ? { type: 'shield-tv' } : null) };

describe('ConfigViewerDirectory', () => {
  const d = new ConfigViewerDirectory({ configService: cs });
  it('uses an established participant first', () => expect(d.personFor({ participantId: 'test-learner', deviceId: 'phone' })).toBe('test-learner'));
  it('falls back to the device owner', () => expect(d.personFor({ deviceId: 'phone' })).toBe('kc'));
  it('strips a fleet: prefix before the lookup', () => expect(d.personFor({ deviceId: 'fleet:phone' })).toBe('kc'));
  it('knows no one for a shared screen', () => expect(d.personFor({ deviceId: 'living-room' })).toBeNull());
  it('knows no one for an unknown device or no device', () => {
    expect(d.personFor({ deviceId: 'fleet:nope' })).toBeNull();
    expect(d.personFor({})).toBeNull();
    expect(d.personFor()).toBeNull();
  });
  it('answers null without a config service', () => {
    expect(new ConfigViewerDirectory({}).personFor({ deviceId: 'phone' })).toBeNull();
  });
});
