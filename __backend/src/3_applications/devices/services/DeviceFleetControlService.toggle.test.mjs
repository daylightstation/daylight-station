import { describe, it, expect, vi } from 'vitest';
import { DeviceFleetControlService } from './DeviceFleetControlService.mjs';

function makeDevice(power) {
  return {
    getState: vi.fn(async () => (power instanceof Error ? Promise.reject(power) : { power })),
    powerOn: vi.fn(async () => ({ ok: true, verified: true })),
    powerOff: vi.fn(async () => ({ ok: true })),
  };
}

function makeService(device, { activeCall = false } = {}) {
  return new DeviceFleetControlService({
    devices: { get: (id) => (id === 'livingroom-tv' ? device : null) },
    configuration: {},
    callControl: { hasActive: () => activeCall, forceEnd: vi.fn() },
    logger: { info: vi.fn(), warn: vi.fn() },
  });
}

describe('DeviceFleetControlService.toggle (a remote\'s power button)', () => {
  it('turns an off device on, and says so', async () => {
    const device = makeDevice({ state: 'off', displays: { tv: 'off' } });
    const result = await makeService(device).toggle('livingroom-tv');
    expect(device.powerOn).toHaveBeenCalledTimes(1);
    expect(device.powerOff).not.toHaveBeenCalled();
    expect(result).toEqual({ kind: 'ok', result: { ok: true, verified: true, action: 'on' } });
  });

  it('turns an on device off', async () => {
    const device = makeDevice({ state: 'on', displays: { tv: 'on' } });
    const result = await makeService(device).toggle('livingroom-tv');
    expect(device.powerOff).toHaveBeenCalledTimes(1);
    expect(result.result.action).toBe('off');
  });

  it('reads one display when asked for one', async () => {
    const device = makeDevice({ state: 'on', displays: { tv: 'off', projector: 'on' } });
    const result = await makeService(device).toggle('livingroom-tv', 'tv');
    expect(device.powerOn).toHaveBeenCalledWith('tv');
    expect(result.result.action).toBe('on');
  });

  it('an unknown or unreadable state turns it on', async () => {
    for (const power of [{ state: 'unknown' }, null, new Error('HA down')]) {
      const device = makeDevice(power);
      expect((await makeService(device).toggle('livingroom-tv')).result.action).toBe('on');
    }
  });

  it('turning off during a video call is refused, as /off is', async () => {
    const device = makeDevice({ state: 'on' });
    expect(await makeService(device, { activeCall: true }).toggle('livingroom-tv')).toEqual({ kind: 'busy' });
    expect(device.powerOff).not.toHaveBeenCalled();
  });

  it('an unknown device is not_found', async () => {
    expect(await makeService(makeDevice({ state: 'on' })).toggle('nope')).toEqual({ kind: 'not_found' });
  });
});
