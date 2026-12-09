import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createDeviceRouter } from './device.mjs';
import { DeviceFleetControlService } from '#apps/devices/services/DeviceFleetControlService.mjs';

const logger = { info() {}, warn() {}, error() {}, debug() {} };

/** The phone remote's rail: power toggle and volume steps, through the real fleet service. */
function app({ power = 'off', activeCall = false, reading = { ok: true, level: 50, appliedIndex: 9, maxIndex: 18 } } = {}) {
  const device = {
    getState: async () => ({ power: { state: power } }),
    powerOn: vi.fn(async () => ({ ok: true })),
    powerOff: vi.fn(async () => ({ ok: true })),
    hasCapability: (c) => c === 'volume',
    volumePolicy: { cap: null, boostMax: null },
    getVolume: async () => reading,
    setVolume: vi.fn(async (level) => ({ ok: true, level })),
  };
  const fleetService = new DeviceFleetControlService({
    devices: { get: (id) => (id === 'portal' ? device : null) },
    configuration: {},
    callControl: { hasActive: () => activeCall, forceEnd: vi.fn() },
    logger,
  });
  const a = express();
  a.use('/api/v1/device', createDeviceRouter({ fleetService, logger }));
  return { a, device };
}

describe('GET /device/:id/toggle', () => {
  it('says which way it went', async () => {
    const res = await request(app({ power: 'off' }).a).get('/api/v1/device/portal/toggle');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, action: 'on' });
  });
  it('turning off during a video call is 409, as /off', async () => {
    const res = await request(app({ power: 'on', activeCall: true }).a).get('/api/v1/device/portal/toggle');
    expect(res.status).toBe(409);
  });
});

describe('GET /device/:id/volume/+ and /-', () => {
  it('steps one notch from the device\'s level', async () => {
    const { a, device } = app();
    expect((await request(a).get('/api/v1/device/portal/volume/+')).body).toMatchObject({ ok: true, level: 56 });
    expect((await request(a).get('/api/v1/device/portal/volume/-')).body).toMatchObject({ ok: true, level: 45 });
    expect(device.setVolume.mock.calls.map((c) => c[0])).toEqual([56, 45]);
  });
  it('an unreadable level answers ok:false, nothing set', async () => {
    const { a, device } = app({ reading: { ok: false, error: 'Volume read not supported' } });
    const res = await request(a).get('/api/v1/device/portal/volume/+');
    expect(res.body).toEqual({ ok: false, error: 'Volume read not supported' });
    expect(device.setVolume).not.toHaveBeenCalled();
  });
});
