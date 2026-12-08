import { describe, expect, it, vi } from 'vitest';
import { createGeoPulseStore } from './GeoPulseLocationStore.mjs';

const TOKEN = 'example-key';
const getUserAuth = () => ({ url: 'https://location.example', token: TOKEN });
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status } });
const logger = () => ({ warn: vi.fn(), info: vi.fn(), debug: vi.fn() });
const NOW = Date.parse('2026-12-08T20:00:00.000Z');

function store({ get = vi.fn(), post = vi.fn(), auth = getUserAuth, now = () => NOW, log = logger() } = {}) {
  return { ...createGeoPulseStore({ getUserAuth: auth, httpClient: { get, post }, now, logger: log }), get, post, log };
}

describe('GeoPulseTimelineSource.lastPointAt', () => {
  it('answers the newest point across segments', async () => {
    const get = vi.fn().mockResolvedValue({ data: { segments: [
      [{ timestamp: '2026-12-08T10:00:00Z', latitude: 47, longitude: -122 }],
      [{ timestamp: '2026-12-08T12:30:00Z', latitude: 47, longitude: -122 }, { timestamp: '2026-12-08T11:00:00Z' }],
    ] } });
    const s = store({ get });
    expect(await s.timeline.lastPointAt({ user: 'member', since: '2026-12-06T20:00:00.000Z' }))
      .toEqual({ kind: 'ok', at: '2026-12-08T12:30:00.000Z' });
    const [url, options] = get.mock.calls[0];
    expect(url).toBe('https://location.example/api/v1/gps/points/path');
    expect(options).toMatchObject({ headers: { 'X-API-Key': TOKEN }, timeout: 7000, maxRedirects: 0,
      params: { from: '2026-12-06T20:00:00.000Z', to: '2026-12-08T20:00:00.000Z' } });
  });

  it('no points is ok with null', async () => {
    const s = store({ get: vi.fn().mockResolvedValue({ data: { segments: [] } }) });
    expect(await s.timeline.lastPointAt({ user: 'member', since: 'x' })).toEqual({ kind: 'ok', at: null });
  });

  it('no auth file is unconfigured; a URL with userinfo or another scheme is refused', async () => {
    expect(await store({ auth: () => null }).timeline.lastPointAt({ user: 'member', since: 'x' })).toEqual({ kind: 'unconfigured' });
    for (const url of ['https://user:pass@location.example', 'ftp://location.example']) {
      const s = store({ auth: () => ({ url, token: TOKEN }) });
      expect((await s.timeline.lastPointAt({ user: 'member', since: 'x' })).kind).toBe('unavailable');
      expect(s.get).not.toHaveBeenCalled();
    }
  });

  it('a refused credential is unavailable/auth, logged without the token, and not retried for 5 minutes', async () => {
    let now = NOW;
    const log = logger();
    const get = vi.fn().mockRejectedValue(httpError(401));
    const s = store({ get, now: () => now, log });
    expect(await s.timeline.lastPointAt({ user: 'member', since: 'x' })).toMatchObject({ kind: 'unavailable', reason: 'auth' });
    expect(await s.timeline.lastPointAt({ user: 'member', since: 'x' })).toMatchObject({ kind: 'unavailable', reason: 'auth' });
    expect(get).toHaveBeenCalledTimes(1);
    now += 5 * 60 * 1000;
    await s.timeline.lastPointAt({ user: 'member', since: 'x' });
    expect(get).toHaveBeenCalledTimes(2);
    expect(log.warn).toHaveBeenCalledWith('location.store.auth_failed', { user: 'member', status: 401 });
    expect(JSON.stringify([log.warn.mock.calls, log.info.mock.calls])).not.toContain(TOKEN);
  });

  it('server errors and timeouts are unavailable with a 60 s retry', async () => {
    const s = store({ get: vi.fn().mockRejectedValueOnce(httpError(502)).mockRejectedValueOnce(Object.assign(new Error('t'), { code: 'ECONNABORTED' })) });
    expect(await s.timeline.lastPointAt({ user: 'member', since: 'x' })).toEqual({ kind: 'unavailable', retryAfterSeconds: 60 });
    expect(await s.timeline.lastPointAt({ user: 'member', since: 'x' })).toEqual({ kind: 'unavailable', retryAfterSeconds: 60 });
  });

  it('a malformed answer is unavailable', async () => {
    const s = store({ get: vi.fn().mockResolvedValue({ data: { nope: true } }) });
    expect(await s.timeline.lastPointAt({ user: 'member', since: 'x' })).toEqual({ kind: 'unavailable' });
  });
});

describe('GeoPulseLocationStore.ingest', () => {
  const point = (n, over = {}) => ({
    id: `p-${n}`, at: `2026-12-08T17:${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}.000Z`, lat: 47.6, lng: -122.3,
    accuracyM: null, altitudeM: null, speedMps: null, bearing: null, battery: null, kind: 'fix', ...over,
  });
  const ok = (data) => ({ data: { accepted: 0, saved: 0, duplicate: 0, filtered: 0, ...data } });

  it('maps each point to a Home Assistant item with null for every unknown', async () => {
    const post = vi.fn().mockResolvedValue(ok({ saved: 2 }));
    const s = store({ post });
    const answer = await s.store.ingest({ user: 'member', sourceId: 'daylight-phone', points: [
      point(1), point(2, { accuracyM: 12, altitudeM: 0, speedMps: 13.4, battery: 0.64 }),
    ] });
    expect(answer).toEqual({ kind: 'ok', saved: 2, duplicate: 0, filtered: 0 });
    const [url, items, options] = post.mock.calls[0];
    expect(url).toBe('https://location.example/api/v1/gps/ingest/home-assistant/batch');
    expect(options.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(options).toMatchObject({ timeout: 7000, maxRedirects: 0 });
    expect(items[0]).toEqual({
      device_id: 'daylight-phone', timestamp: '2026-12-08T17:00:01.000Z',
      location: { latitude: 47.6, longitude: -122.3, accuracy: null, altitude: null, speed: null },
      battery: { level: null },
    });
    expect(items[1].location).toEqual({ latitude: 47.6, longitude: -122.3, accuracy: 12, altitude: 0, speed: 13.4 });
    expect(items[1].battery).toEqual({ level: 64 });
  });

  it('sends at most 500 items a call and adds the answers up', async () => {
    const post = vi.fn().mockImplementation(async (_url, items) => ok({ saved: items.length - 1, duplicate: 1 }));
    const s = store({ post });
    const points = Array.from({ length: 1200 }, (_, n) => point(n));
    expect(await s.store.ingest({ user: 'member', sourceId: 'daylight-phone', points }))
      .toEqual({ kind: 'ok', saved: 1197, duplicate: 3, filtered: 0 });
    expect(post.mock.calls.map(([, items]) => items.length)).toEqual([500, 500, 200]);
  });

  it('413 splits the call in two, once', async () => {
    const post = vi.fn()
      .mockRejectedValueOnce(httpError(413))
      .mockResolvedValueOnce(ok({ saved: 2 }))
      .mockResolvedValueOnce(ok({ saved: 2 }));
    const s = store({ post });
    expect(await s.store.ingest({ user: 'member', sourceId: 'd', points: [point(1), point(2), point(3), point(4)] }))
      .toMatchObject({ kind: 'ok', saved: 4 });
    expect(post.mock.calls.map(([, items]) => items.length)).toEqual([4, 2, 2]);

    const again = vi.fn().mockRejectedValue(httpError(413));
    expect((await store({ post: again }).store.ingest({ user: 'member', sourceId: 'd', points: [point(1), point(2)] })).kind).toBe('rejected');
    expect(again).toHaveBeenCalledTimes(2);
  });

  it('404 on the batch path falls back to the single endpoint, 10 at a time, and remembers it', async () => {
    let inFlight = 0;
    let most = 0;
    const post = vi.fn().mockImplementation(async (url) => {
      if (url.endsWith('/batch')) throw httpError(404);
      inFlight += 1; most = Math.max(most, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight -= 1;
      return { data: {} };
    });
    const s = store({ post });
    const points = Array.from({ length: 25 }, (_, n) => point(n));
    expect(await s.store.ingest({ user: 'member', sourceId: 'd', points })).toEqual({ kind: 'ok', saved: 25, duplicate: 0, filtered: 0 });
    expect(most).toBe(10);
    const singleCalls = post.mock.calls.filter(([url]) => url.endsWith('/home-assistant'));
    expect(singleCalls).toHaveLength(25);
    expect(singleCalls[0][1]).toMatchObject({ device_id: 'd', timestamp: points[0].at });
    post.mockClear();
    await s.store.ingest({ user: 'member', sourceId: 'd', points: [point(1)] });
    expect(post.mock.calls.map(([url]) => url)).toEqual(['https://location.example/api/v1/gps/ingest/home-assistant']);
  });

  it('singleIngest in the auth file uses the single endpoint from the start', async () => {
    const post = vi.fn().mockResolvedValue({ data: { saved: 1 } });
    const s = store({ post, auth: () => ({ url: 'https://location.example', token: TOKEN, singleIngest: true }) });
    await s.store.ingest({ user: 'member', sourceId: 'd', points: [point(1)] });
    expect(post.mock.calls[0][0]).toBe('https://location.example/api/v1/gps/ingest/home-assistant');
  });

  it('401 is unavailable/auth, the token never logged; no auth file is unconfigured', async () => {
    const log = logger();
    const s = store({ post: vi.fn().mockRejectedValue(httpError(401)), log });
    expect(await s.store.ingest({ user: 'member', sourceId: 'd', points: [point(1)] }))
      .toEqual({ kind: 'unavailable', reason: 'auth', retryAfterSeconds: 300 });
    expect(JSON.stringify([log.warn.mock.calls, log.info.mock.calls])).not.toContain(TOKEN);
    expect(await store({ auth: () => null }).store.ingest({ user: 'member', sourceId: 'd', points: [point(1)] }))
      .toEqual({ kind: 'unconfigured' });
  });

  it('a server error is unavailable with a 60 s retry', async () => {
    const s = store({ post: vi.fn().mockRejectedValue(httpError(503)) });
    expect(await s.store.ingest({ user: 'member', sourceId: 'd', points: [point(1)] })).toEqual({ kind: 'unavailable', retryAfterSeconds: 60 });
  });
});
