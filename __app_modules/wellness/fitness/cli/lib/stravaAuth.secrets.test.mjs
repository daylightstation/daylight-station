import { describe, it, expect, vi, afterEach } from 'vitest';
import { refreshIfNeeded, loadUserAuth } from './stravaAuth.mjs';

function fakeSecrets(user) {
  const store = { user: { ...user } };
  return {
    store,
    getSystemAuth: (p, k) => ({ client_id: 1, client_secret: 's' })[k] ?? null,
    getUserAuth: (service, username) => (service === 'strava' && username === 'alice' ? store.user : null),
    setUserAuth: vi.fn((service, value, username) => { store.user = value; }),
    flushSecrets: vi.fn(async () => {}),
  };
}

describe('stravaAuth through the secrets provider', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the user token from ctx.secrets', async () => {
    const ctx = { username: 'alice', secrets: fakeSecrets({ refresh: 'r0' }) };
    expect(await loadUserAuth(ctx)).toEqual({ refresh: 'r0' });
  });

  it('a refresh saves the new token through setUserAuth, not a file', async () => {
    const secrets = fakeSecrets({ refresh: 'r0', access_token: 'old', expires_at: 0 });
    const ctx = { username: 'alice', secrets, saveYaml: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ access_token: 'new', refresh_token: 'r1', expires_at: 9999999999 }),
      text: async () => '',
    })));
    const out = await refreshIfNeeded(ctx);
    expect(out.access_token).toBe('new');
    expect(secrets.setUserAuth).toHaveBeenCalledWith('strava', expect.objectContaining({ refresh: 'r1', access_token: 'new' }), 'alice');
    expect(secrets.flushSecrets).toHaveBeenCalled();
    expect(ctx.saveYaml).not.toHaveBeenCalled();
  });
});
