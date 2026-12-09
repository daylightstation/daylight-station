import { describe, it, expect, vi } from 'vitest';
import { HomeAssistantVolumeAdapter } from './HomeAssistantVolumeAdapter.mjs';
import { isVolumeControl } from '#apps/devices/ports/IVolumeControl.mjs';

const ENTITY = 'media_player.living_room_tv';
const logger = { info: vi.fn(), warn: vi.fn() };

function gatewayFor(state = 'on', attributes = { volume_level: 0.12 }) {
  return {
    getState: vi.fn(async () => (state === null ? null : { entityId: ENTITY, state, attributes })),
    callService: vi.fn(async () => ({ ok: true })),
  };
}
const adapterOn = (gateway) => new HomeAssistantVolumeAdapter({ entity: ENTITY }, { gateway, logger });

describe('HomeAssistantVolumeAdapter', () => {
  it('implements IVolumeControl with its own step', () => {
    const adapter = adapterOn(gatewayFor());
    expect(isVolumeControl(adapter)).toBe(true);
    expect(adapter.hasVolumeControl()).toBe(true);
    expect(typeof adapter.stepVolume).toBe('function');
  });

  it('requires a gateway and a media_player entity', () => {
    expect(() => new HomeAssistantVolumeAdapter({ entity: ENTITY }, {})).toThrow(/gateway/);
    expect(() => new HomeAssistantVolumeAdapter({ entity: 'script.tv_volume' }, { gateway: gatewayFor() })).toThrow(/media_player/);
    expect(() => new HomeAssistantVolumeAdapter({}, { gateway: gatewayFor() })).toThrow(/media_player/);
  });

  it('steps with HA\'s volume_up / volume_down, without setting a level', async () => {
    const gateway = gatewayFor();
    const adapter = adapterOn(gateway);

    expect(await adapter.stepVolume(1)).toEqual({ ok: true, stepped: 1 });
    expect(await adapter.stepVolume(-1)).toEqual({ ok: true, stepped: -1 });
    expect(gateway.callService.mock.calls).toEqual([
      ['media_player', 'volume_up', { entity_id: ENTITY }],
      ['media_player', 'volume_down', { entity_id: ENTITY }],
    ]);
  });

  it('sets a level as volume_set with level / 100', async () => {
    const gateway = gatewayFor();
    expect(await adapterOn(gateway).setVolume(15)).toEqual({ ok: true, level: 15 });
    expect(gateway.callService).toHaveBeenCalledWith('media_player', 'volume_set', { entity_id: ENTITY, volume_level: 0.15 });
  });

  it('rejects a level outside 0..100 or a bad direction without calling HA', async () => {
    const gateway = gatewayFor();
    const adapter = adapterOn(gateway);
    for (const bad of [-1, 101, 12.5, '+', null]) expect((await adapter.setVolume(bad)).ok).toBe(false);
    for (const bad of [0, 2, '+']) expect((await adapter.stepVolume(bad)).ok).toBe(false);
    expect(gateway.callService).not.toHaveBeenCalled();
  });

  it.each([
    ['unavailable', 'unavailable'],
    ['unknown', 'unavailable'],
    [null, 'unavailable'],
    ['off', 'off'],
    ['standby', 'off'],
  ])('a TV whose entity is %s answers reason %s and calls nothing', async (state, reason) => {
    const gateway = gatewayFor(state, {});
    const adapter = adapterOn(gateway);

    const step = await adapter.stepVolume(1);
    const set = await adapter.setVolume(20);

    for (const result of [step, set]) {
      expect(result).toMatchObject({ ok: false, reason });
      expect(result.error).toMatch(/turn (the TV|it) on/);
    }
    expect(gateway.callService).not.toHaveBeenCalled();
  });

  it('passes an HA failure through as ok:false', async () => {
    const gateway = gatewayFor();
    gateway.callService.mockResolvedValue({ ok: false, error: 'HTTP 500' });
    expect(await adapterOn(gateway).stepVolume(1)).toEqual({ ok: false, error: 'HTTP 500' });
  });

  it('reads volume_level as 0..100', async () => {
    expect(await adapterOn(gatewayFor('on', { volume_level: 0.12 })).getVolume()).toEqual({ ok: true, level: 12 });
    expect(await adapterOn(gatewayFor('playing', { volume_level: 0.305 })).getVolume()).toEqual({ ok: true, level: 31 });
    expect((await adapterOn(gatewayFor('on', {})).getVolume()).ok).toBe(false);
    expect(await adapterOn(gatewayFor('unavailable', {})).getVolume()).toMatchObject({ ok: false, reason: 'unavailable' });
  });
});
