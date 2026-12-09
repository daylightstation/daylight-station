import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createDeviceRouter } from './device.mjs';
import { DeviceSessionApiService } from '#apps/devices/services/DeviceSessionApiService.mjs';

const logger = { info() {}, warn() {}, error() {}, debug() {} };

function app({ snapshot = null, wakeable = [] } = {}) {
  const sessionControl = { getSnapshot: () => snapshot };
  const sessionService = new DeviceSessionApiService({
    sessionControl, logger, wakeable: (id) => wakeable.includes(id),
  });
  const a = express();
  a.use('/api/v1/device', createDeviceRouter({ sessionService }));
  return a;
}

const asleep = { online: false, snapshot: { state: 'idle', currentItem: null }, lastSeenAt: '2026-12-09T08:00:00Z' };

describe('a screen home can wake answers its session as ready', () => {
  it('asleep and wakeable: 204, a send wakes it', async () => {
    expect((await request(app({ snapshot: asleep, wakeable: ['portal'] })).get('/api/v1/device/portal/session')).status).toBe(204);
  });
  it('not heard from since the backend started, and wakeable: 204', async () => {
    expect((await request(app({ snapshot: null, wakeable: ['portal'] })).get('/api/v1/device/portal/session')).status).toBe(204);
  });
  it('asleep and not wakeable: still 503 offline, and 404 when never heard from', async () => {
    const off = await request(app({ snapshot: asleep })).get('/api/v1/device/speaker-red/session');
    expect(off.status).toBe(503);
    expect(off.body.offline).toBe(true);
    expect((await request(app()).get('/api/v1/device/speaker-red/session')).status).toBe(404);
  });
  it('a wakeable screen that is online answers what it is doing', async () => {
    const playing = { online: true, snapshot: { state: 'playing', currentItem: { title: 'Flows' }, queue: { items: [] } } };
    expect((await request(app({ snapshot: playing, wakeable: ['portal'] })).get('/api/v1/device/portal/session')).status).toBe(200);
  });
});
