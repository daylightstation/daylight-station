import { describe, it, expect, vi } from 'vitest';
import { ENVIRONMENT_PATH, assertShadowDataRoot } from './agendaShadowDataRoot.mjs';

const baseURL = 'http://127.0.0.1:3999';
const answer = (body, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
}));

describe('assertShadowDataRoot', () => {
  it('passes only when the server says it reads a shadow tree', async () => {
    const fetch = answer({ dataRoot: 'shadow' });
    await expect(assertShadowDataRoot({ baseURL, token: 't', fetch })).resolves.toEqual({ dataRoot: 'shadow' });
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe(`${baseURL}${ENVIRONMENT_PATH}`);
    expect(init.headers.Authorization).toBe('Bearer t');
  });

  it('throws for the household tree', async () => {
    await expect(assertShadowDataRoot({ baseURL, token: 't', fetch: answer({ dataRoot: 'household' }) }))
      .rejects.toThrow(/Refusing to run.*"household"/);
  });

  it('throws when the answer names no data root', async () => {
    await expect(assertShadowDataRoot({ baseURL, token: 't', fetch: answer({}) })).rejects.toThrow(/null/);
  });

  it('throws for a server without the route (an older build)', async () => {
    await expect(assertShadowDataRoot({ baseURL, token: 't', fetch: answer({ code: 'not_found' }, 404) }))
      .rejects.toThrow(/answered 404/);
  });

  it('throws when the server cannot be reached', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(assertShadowDataRoot({ baseURL, token: 't', fetch })).rejects.toThrow(/could not be asked/);
  });

  it('throws on an answer that is not JSON', async () => {
    const fetch = vi.fn(async () => new Response('<html>', { status: 200 }));
    await expect(assertShadowDataRoot({ baseURL, token: 't', fetch })).rejects.toThrow(/did not answer JSON/);
  });

  it('throws before asking when BASE_URL or the token is missing', async () => {
    const fetch = answer({ dataRoot: 'shadow' });
    await expect(assertShadowDataRoot({ token: 't', fetch })).rejects.toThrow(/BASE_URL/);
    await expect(assertShadowDataRoot({ baseURL, fetch })).rejects.toThrow(/token/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the Agenda live fixture asks first', () => {
  const env = { BASE_URL: baseURL, AGENDA_TEST_TOKEN: 't', AGENDA_TEST_HOUSEHOLD: 'home' };
  const apiRequest = () => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() });

  it('throws before any write or sign-in when the server reads household data', async () => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const { createAgendaFixture } = await import('../live/flow/agenda/fixture.mjs');
    const request = apiRequest();
    const page = { addInitScript: vi.fn() };
    const testInfo = { outputPath: vi.fn(() => { throw new Error('nothing may be written'); }) };
    await expect(createAgendaFixture({ page, request, fetch: answer({ dataRoot: 'household' }) }, testInfo))
      .rejects.toThrow(/Refusing to run/);
    for (const method of Object.values(request)) expect(method).not.toHaveBeenCalled();
    expect(page.addInitScript).not.toHaveBeenCalled();
    expect(testInfo.outputPath).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('on a shadow tree it signs the page in and creates nothing until a test asks', async () => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const dir = mkdtempSync(path.join(tmpdir(), 'agenda-fixture-'));
    const { createAgendaFixture } = await import('../live/flow/agenda/fixture.mjs');
    const request = apiRequest();
    const page = { addInitScript: vi.fn(async () => {}) };
    const testInfo = { outputPath: (name) => path.join(dir, name) };
    const fixture = await createAgendaFixture({ page, request, fetch: answer({ dataRoot: 'shadow' }) }, testInfo);
    expect(fixture.id).toMatch(/^live-/);
    expect(page.addInitScript).toHaveBeenCalledTimes(1);
    for (const method of Object.values(request)) expect(method).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
});
