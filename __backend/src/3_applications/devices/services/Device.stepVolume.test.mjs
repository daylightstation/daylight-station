import { describe, it, expect, vi } from 'vitest';
import { Device } from './Device.mjs';
import { DeviceFleetControlService } from './DeviceFleetControlService.mjs';

const ENTITY = 'media_player.living_room_tv';
const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };

/**
 * A volume control with its own step, behaving as the Home Assistant adapter
 * does (HomeAssistantVolumeAdapter.test.mjs covers the adapter itself): an
 * entity that is not on answers ok:false with a reason and calls nothing.
 */
function haVolumeControl(gateway) {
  const offline = async () => {
    const s = await gateway.getState(ENTITY);
    return s.state === 'unavailable' ? { ok: false, reason: 'unavailable', error: `${ENTITY} is unavailable` } : null;
  };
  return {
    hasVolumeControl: () => true,
    async setVolume(level) {
      const off = await offline(); if (off) return off;
      await gateway.callService('media_player', 'volume_set', { entity_id: ENTITY, volume_level: level / 100 });
      return { ok: true, level };
    },
    async stepVolume(direction) {
      const off = await offline(); if (off) return off;
      await gateway.callService('media_player', direction === 1 ? 'volume_up' : 'volume_down', { entity_id: ENTITY });
      return { ok: true, stepped: direction };
    },
    async getVolume() {
      const off = await offline(); if (off) return off;
      const s = await gateway.getState(ENTITY);
      return { ok: true, level: Math.round(s.attributes.volume_level * 100) };
    },
  };
}

function tv({ state = 'on', volumeLevel = 0.2, cap = null, boostMax = null } = {}) {
  const gateway = {
    getState: vi.fn(async () => ({ entityId: ENTITY, state, attributes: { volume_level: volumeLevel } })),
    callService: vi.fn(async () => ({ ok: true })),
  };
  const volumeControl = haVolumeControl(gateway);
  const device = new Device(
    { id: 'livingroom-tv', type: 'shield-tv', volumeCap: cap, volumeBoostMax: boostMax },
    { volumeControl },
    { logger },
  );
  const service = new DeviceFleetControlService({
    devices: { get: (id) => (id === 'livingroom-tv' ? device : null) },
    configuration: {},
    logger,
  });
  return { device, gateway, service };
}

const calls = (gateway) => gateway.callService.mock.calls.map(([, service]) => service);

describe('volume + / - on a Home Assistant TV', () => {
  it('steps with the TV\'s own volume_up / volume_down', async () => {
    const { gateway, service } = tv();

    expect(await service.volume('livingroom-tv', '+')).toEqual({ kind: 'ok', result: { ok: true, stepped: 1 } });
    expect(await service.volume('livingroom-tv', '-')).toEqual({ kind: 'ok', result: { ok: true, stepped: -1 } });
    expect(calls(gateway)).toEqual(['volume_up', 'volume_down']);
  });

  it('a TV that is off answers ok:false with a reason, and is not turned on', async () => {
    const { gateway, service } = tv({ state: 'unavailable' });

    const result = await service.volume('livingroom-tv', '+');

    expect(result.kind).toBe('ok');
    expect(result.result).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(gateway.callService).not.toHaveBeenCalled();
  });

  it('a level is volume_set under the cap', async () => {
    const { gateway, service } = tv({ cap: 30 });
    await service.volume('livingroom-tv', 45);
    expect(gateway.callService).toHaveBeenCalledWith('media_player', 'volume_set', { entity_id: ENTITY, volume_level: 0.3 });
  });

  it('does not step up at the cap', async () => {
    const { gateway, service } = tv({ cap: 30, volumeLevel: 0.3 });

    const up = await service.volume('livingroom-tv', '+');
    expect(up.result).toMatchObject({ ok: true, level: 30, stepped: 0, capped: true, cappedAt: 30 });
    expect(gateway.callService).not.toHaveBeenCalled();

    // Down is always allowed.
    await service.volume('livingroom-tv', '-');
    expect(calls(gateway)).toEqual(['volume_down']);
  });

  it('steps up below the cap', async () => {
    const { gateway, service } = tv({ cap: 30, volumeLevel: 0.29 });
    expect((await service.volume('livingroom-tv', '+')).result).toEqual({ ok: true, stepped: 1 });
    expect(calls(gateway)).toEqual(['volume_up']);
  });

  it('boost_max holds even for a caller that passes no ceiling', async () => {
    const { device, gateway } = tv({ boostMax: 40, volumeLevel: 0.4 });
    expect(await device.stepVolume(1)).toMatchObject({ ok: true, stepped: 0, capped: true, cappedAt: 40 });
    expect(gateway.callService).not.toHaveBeenCalled();
  });

  it('is a volume device that steps natively', () => {
    const { device } = tv();
    expect(device.hasCapability('volume')).toBe(true);
    expect(device.getCapabilities().volume).toBe('explicit');
    expect(device.stepsVolumeNatively).toBe(true);
  });
});
