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
