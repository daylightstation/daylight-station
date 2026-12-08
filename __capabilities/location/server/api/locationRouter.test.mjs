import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from '../../../../tests/_lib/memory-http/request.mjs';
import { createLocationModule } from '../composition.mjs';
import { createMemoryLocationStore } from '../adapters/MemoryLocationStore.mjs';

const TOKEN = 'phone-device-token';
const NOW = Date.parse('2026-12-08T18:00:00.000Z');
const DEVICES = {
  phone: { location: { users: ['member'] } },
  'phone-emulator': {},
};
const point = (n) => ({ id: `p-install-${n}`, at: new Date(NOW - 60_000 * n).toISOString(), lat: 47.6, lng: -122.3 });
const batch = { batchId: 'b-0001-abc', deviceId: 'daylight-phone', points: [point(1), point(2)] };

function app({ unconfigured = false } = {}) {
  const memory = createMemoryLocationStore();
  if (unconfigured) memory.data.unconfigured.add('member');
  const ledgerUsers = {};
  const publish = vi.fn();
  const module = createLocationModule({
    listUsers: () => ['member'], now: () => NOW,
    deviceConfig: (key) => DEVICES[key] ?? null,
    checkDeviceToken: (key, token) => (key === 'phone' && token === TOKEN ? true : 'wrong_token'),
    publish,
    adapters: {
      store: memory.store, timeline: memory.timeline,
      ledger: { load: (user) => structuredClone(ledgerUsers[user] ?? { batches: {}, events: {} }), save: (user, l) => { ledgerUsers[user] = structuredClone(l); } },
    },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  });
  const server = express();
  server.use(express.json());
  server.use('/location', module.router);
  return { server, memory, publish };
}

const post = (server, { device = 'fleet:phone', token = TOKEN, user = 'member', body = batch } = {}) => {
  let req = request(server).post(`/location/points${user ? `?user=${user}` : ''}`);
  if (device) req = req.set('X-Daylight-Device', device);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

describe('POST /location/points', () => {
  it('stores a batch from the bound phone, then answers its resend as a duplicate', async () => {
    const { server, publish } = app();
    const first = await post(server);
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toBe('private, no-store');
    expect(first.body).toEqual({ ok: true, batchId: 'b-0001-abc', stored: true, duplicate: false, store: { saved: 2, duplicate: 0, filtered: 0 } });
    expect(publish).toHaveBeenCalledWith('location', expect.objectContaining({ type: 'location.points.received', user: 'member', points: 2 }));
    expect(JSON.stringify(publish.mock.calls)).not.toContain('47.6');
    const again = await post(server);
    expect(again).toMatchObject({ status: 200, body: { ok: true, batchId: 'b-0001-abc', duplicate: true } });
  });

  it('no device and no token: 401', async () => {
    const res = await post(app().server, { device: null, token: null });
    expect(res).toMatchObject({ status: 401, body: { ok: false, error: 'device_token_invalid' } });
  });

  it('the bound phone with a wrong or missing token: 401', async () => {
    expect((await post(app().server, { token: 'not-it' })).body).toMatchObject({ error: 'device_token_invalid', reason: 'wrong_token' });
    expect((await post(app().server, { token: null })).status).toBe(401);
  });

  it('the right token for a user the phone is not bound to: 403', async () => {
    const res = await post(app().server, { user: 'someone-else' });
    expect(res).toMatchObject({ status: 403, body: { error: 'device_not_allowed', reason: 'user_not_bound' } });
  });

  it('the phone emulator has no location binding: 403, with or without a token', async () => {
    const { server, memory } = app();
    expect((await post(server, { device: 'fleet:phone-emulator' })).status).toBe(403);
    expect((await post(server, { device: 'fleet:phone-emulator', token: null })).status).toBe(403);
    expect(memory.store.calls).toHaveLength(0);
  });

  it('a store not set up yet: 503 store_unconfigured with Retry-After', async () => {
    const res = await post(app({ unconfigured: true }).server);
    expect(res).toMatchObject({ status: 503, body: { ok: false, error: 'store_unconfigured', retryAfterSeconds: 3600 } });
    expect(res.headers['retry-after']).toBe('3600');
  });

  it('a broken batch: 400; too many points: 413; some bad points: 422 with the rest stored', async () => {
    const { server } = app();
    expect((await post(server, { body: { ...batch, batchId: 'x' } })).status).toBe(400);
    const many = Array.from({ length: 501 }, (_, n) => point(n));
    expect((await post(server, { body: { ...batch, points: many } })).status).toBe(413);
    const res = await post(server, { body: { ...batch, batchId: 'b-0002-abc', points: [point(3), { ...point(4), lng: 500 }] } });
    expect(res).toMatchObject({ status: 422, body: { ok: false, error: 'invalid_batch', stored: true, rejected: [{ id: 'p-install-4', reason: 'invalid_coordinates' }] } });
  });
});
