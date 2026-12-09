import { describe, it, expect, vi } from 'vitest';
import { InfisicalSecretsProvider } from './InfisicalSecretsProvider.mjs';

const LEAK = 'leaky-secret-value-0001';

/** In-memory Infisical: { '/system': { name: value } }. `down` makes every call reject. */
export function fakeInfisical(initial = {}) {
  const folders = structuredClone(initial);
  const state = { down: false, calls: [] };
  const guard = (op) => {
    state.calls.push(op);
    if (state.down) return Promise.reject(Object.assign(new Error('fetch failed'), { name: 'TypeError', code: 'ECONNREFUSED' }));
    return null;
  };
  return {
    folders,
    state,
    addSensitiveSource: vi.fn(),
    listFolders: async () => guard('folders') ?? Object.keys(folders).map((p) => p.slice(1)),
    listSecrets: async ({ path }) => guard(`list ${path}`) ?? Object.entries(folders[path] ?? {}).map(([name, value]) => ({ name, value })),
    upsertSecret: async ({ path, name, value }) => guard(`upsert ${path} ${name}`) ?? void ((folders[path] ??= {})[name] = value),
    deleteSecret: async ({ path, name }) => guard(`delete ${path} ${name}`) ?? void delete folders[path]?.[name],
  };
}

export function manualTimers() {
  const pending = [];
  return {
    setTimer: (fn, ms) => { const t = { fn, ms }; pending.push(t); return t; },
    async runAll() {
      const batch = pending.splice(0);
      for (const t of batch) await t.fn();
      await new Promise((r) => setTimeout(r, 0));
    },
    pending,
  };
}

export function makeLogger() {
  const calls = [];
  const logger = {};
  for (const level of ['debug', 'info', 'warn', 'error']) logger[level] = vi.fn((event, data) => calls.push({ level, event, data }));
  return { logger, calls };
}

const SEED = {
  '/system': { openai__api_key: 'sk-1', telegram__nutribot: 'json:{"token":"t1"}', OPENAI_API_KEY: 'flat-1' },
  '/household': { plex__token: LEAK, 'fullykiosk-piano__password': 'pw' },
  '/user_alice': { strava__refresh: 'r1', strava__expires_at: 'json:1700000000' },
  '/random': { x__y: 'ignored' },
};

function build({ seed = SEED, fallback = null, ...opts } = {}) {
  const client = fakeInfisical(seed);
  const timers = manualTimers();
  const { logger, calls } = makeLogger();
  const provider = new InfisicalSecretsProvider({ client, logger, fallback, setTimer: timers.setTimer, bootTimeoutMs: 50, ...opts });
  return { client, timers, logger, calls, provider };
}

describe('InfisicalSecretsProvider — load and read', () => {
  it('serves every scope from Infisical', async () => {
    const { provider } = build();
    await provider.initialize();
    expect(provider.status().state).toBe('ready');
    expect(provider.getSystemAuth('openai', 'api_key')).toBe('sk-1');
    expect(provider.getSystemAuth('telegram', 'nutribot')).toEqual({ token: 't1' });
    expect(provider.getSecret('OPENAI_API_KEY')).toBe('flat-1');
    expect(provider.getHouseholdAuth('default', 'plex')).toEqual({ token: LEAK });
    expect(provider.getHouseholdAuth('default', 'fullykiosk-piano')).toEqual({ password: 'pw' });
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'r1', expires_at: 1700000000 });
    expect(provider.getUserAuth('alice', 'nope')).toBeNull();
    expect(provider.householdAuthSource('default', 'plex')).toBe('infisical');
  });

  it('hands out copies, so a caller cannot change what is in effect', async () => {
    const { provider } = build();
    await provider.initialize();
    provider.getUserAuth('alice', 'strava').refresh = 'mutated';
    expect(provider.getUserAuth('alice', 'strava').refresh).toBe('r1');
  });

  it('ignores unknown folders by name', async () => {
    const { provider, calls } = build();
    await provider.initialize();
    expect(calls.find((c) => c.event === 'secrets.infisical.folder_ignored')?.data).toEqual({ folder: 'random' });
  });

  it('falls back on a miss only, and says so once per name', async () => {
    const fallback = {
      initialize: vi.fn(async () => {}),
      getUserAuth: (u, s) => (s === 'withings' ? { token: 'from-yaml' } : null),
      getHouseholdAuth: () => null, getSystemAuth: () => null, getSecret: () => null,
    };
    const { provider, calls } = build({ fallback });
    await provider.initialize();
    expect(provider.getUserAuth('alice', 'withings')).toEqual({ token: 'from-yaml' });
    expect(provider.getUserAuth('alice', 'withings')).toEqual({ token: 'from-yaml' });
    expect(provider.getUserAuth('alice', 'strava').refresh).toBe('r1');
    const fb = calls.filter((c) => c.event === 'secrets.fallback.read');
    expect(fb.map((c) => c.data)).toEqual([{ scope: 'user', service: 'withings' }]);
    expect(provider.householdAuthSource('default', 'nothing')).toBe('file');
  });

  it('logs the first read of each name with its source', async () => {
    const { provider, calls } = build();
    await provider.initialize();
    provider.getHouseholdAuth('default', 'plex');
    provider.getHouseholdAuth('default', 'plex');
    const first = calls.filter((c) => c.event === 'secrets.read.first');
    expect(first.map((c) => c.data)).toEqual([{ scope: 'household', service: 'plex', source: 'infisical' }]);
  });

  it('boots_when_unreachable_and_recovers', async () => {
    const { provider, client, timers } = build();
    client.state.down = true;
    await provider.initialize();
    expect(provider.status().state).toBe('unavailable');
    expect(provider.status().lastCause).toBe('TypeError ECONNREFUSED');
    expect(provider.getHouseholdAuth('default', 'plex')).toBeNull();
    client.state.down = false;
    await timers.runAll();
    expect(provider.status().state).toBe('ready');
    expect(provider.getHouseholdAuth('default', 'plex')).toEqual({ token: LEAK });
  });

  it('a boot that hangs past bootTimeoutMs still returns', async () => {
    const { provider, client } = build({ bootTimeoutMs: 20 });
    client.listFolders = () => new Promise(() => {});
    const started = Date.now();
    await provider.initialize();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(provider.status().state).toBe('unavailable');
    expect(provider.status().lastCause).toBe('timeout');
  });

  it('a failed periodic reload keeps the values in effect', async () => {
    const { provider, client, timers } = build();
    await provider.initialize();
    client.state.down = true;
    await timers.runAll();
    expect(provider.getHouseholdAuth('default', 'plex')).toEqual({ token: LEAK });
    expect(provider.status().state).toBe('ready');
  });

  it('a periodic reload picks up an edit made in Infisical', async () => {
    const { provider, client, timers } = build();
    await provider.initialize();
    client.folders['/household'].plex__token = 'rotated';
    await timers.runAll();
    expect(provider.getHouseholdAuth('default', 'plex')).toEqual({ token: 'rotated' });
  });

  it('refreshHouseholdAuth re-reads the household folder, rate-limited', async () => {
    let t = 0;
    const { provider, client } = build({ now: () => t });
    await provider.initialize();
    client.folders['/household'].plex__token = 'new';
    expect(await provider.refreshHouseholdAuth('default', 'plex')).toEqual({ refreshed: true });
    expect(provider.getHouseholdAuth('default', 'plex')).toEqual({ token: 'new' });
    t += 1000;
    expect(await provider.refreshHouseholdAuth('default', 'plex')).toEqual({ refreshed: false, reason: 'rate_limited' });
  });

  it('never logs a secret value', async () => {
    const { provider, client, timers, calls } = build();
    client.state.down = true;
    await provider.initialize();
    client.state.down = false;
    await timers.runAll();
    provider.getHouseholdAuth('default', 'plex');
    expect(JSON.stringify(calls)).not.toContain(LEAK);
  });
});

describe('InfisicalSecretsProvider — writes', () => {
  it('a write is visible at once and lands in Infisical as one secret per field', async () => {
    const { provider, client } = build();
    await provider.initialize();
    provider.setUserAuth('alice', 'strava', { refresh: 'r2', expires_at: 1800000000, access_token: 'a2' });
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'r2', expires_at: 1800000000, access_token: 'a2' });
    await provider.flush();
    expect(client.folders['/user_alice']).toEqual({
      strava__refresh: 'r2', strava__expires_at: 'json:1800000000', strava__access_token: 'a2',
    });
  });

  it('only changed fields are written; a removed field is deleted', async () => {
    const { provider, client } = build();
    await provider.initialize();
    client.state.calls.length = 0;
    provider.setUserAuth('alice', 'strava', { refresh: 'r1' });
    await provider.flush();
    expect(client.state.calls).toEqual(['delete /user_alice strava__expires_at']);
  });

  it('serializes_writes_per_service', async () => {
    const { provider, client } = build();
    await provider.initialize();
    const realUpsert = client.upsertSecret;
    client.upsertSecret = async (args) => { await new Promise((r) => setTimeout(r, 5)); return realUpsert(args); };
    provider.setUserAuth('alice', 'strava', { refresh: 'A', access_token: 'A', scope: 'only-in-first' });
    provider.setUserAuth('alice', 'strava', { refresh: 'B', access_token: 'B' });
    await provider.flush();
    expect(client.folders['/user_alice']).toEqual({ strava__refresh: 'B', strava__access_token: 'B' });
  });

  it('write_survives_outage', async () => {
    const { provider, client, timers, calls } = build();
    await provider.initialize();
    client.state.down = true;
    provider.setUserAuth('alice', 'strava', { refresh: 'r9' });
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'r9' });
    let flushed = false;
    const flushing = provider.flush().then(() => { flushed = true; });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.some((c) => c.event === 'secrets.write.retry')).toBe(true);
    // A periodic reload while the write is pending must not undo it.
    client.state.down = false;
    client.upsertSecret = ((orig) => async (args) => { if (client.state.down) throw new Error('down'); return orig(args); })(client.upsertSecret);
    await timers.runAll();
    await flushing;
    expect(flushed).toBe(true);
    expect(client.folders['/user_alice']).toEqual({ strava__refresh: 'r9' });
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'r9' });
  });

  it('a reload while a write is still failing keeps the new value in memory', async () => {
    const { provider, client, timers } = build();
    await provider.initialize();
    client.upsertSecret = async () => { throw new Error('write refused'); };
    client.deleteSecret = async () => { throw new Error('write refused'); };
    provider.setUserAuth('alice', 'strava', { refresh: 'kept' });
    await new Promise((r) => setTimeout(r, 0));
    await timers.runAll(); // runs the reload and a retry
    expect(provider.getUserAuth('alice', 'strava')).toEqual({ refresh: 'kept' });
  });

  it('setSystemAuth, setHouseholdAuth and setSecret land in their folders', async () => {
    const { provider, client } = build();
    await provider.initialize();
    provider.setSystemAuth('openai', 'org', 'o-1');
    provider.setHouseholdAuth('default', 'immich', { key: 'k' });
    provider.setHouseholdAuth('cabin', 'plex', { token: 'c' });
    provider.setSecret('NEW_FLAT', 'f');
    await provider.flush();
    expect(client.folders['/system']).toMatchObject({ openai__api_key: 'sk-1', openai__org: 'o-1', NEW_FLAT: 'f' });
    expect(client.folders['/household'].immich__key).toBe('k');
    expect(client.folders['/household_cabin']).toEqual({ plex__token: 'c' });
    expect(provider.getSystemAuth('openai', 'org')).toBe('o-1');
    expect(provider.getSecret('NEW_FLAT')).toBe('f');
  });

  it('flush gives up after flushTimeoutMs and says how many are pending', async () => {
    const { provider, client, calls } = build({ flushTimeoutMs: 20 });
    await provider.initialize();
    client.state.down = true;
    provider.setUserAuth('alice', 'strava', { refresh: 'x' });
    await provider.flush();
    expect(calls.find((c) => c.event === 'secrets.write.flush_timeout')?.data).toEqual({ pending: 1 });
  });

  it('never logs a written value', async () => {
    const { provider, client, calls } = build({ flushTimeoutMs: 20 });
    await provider.initialize();
    client.upsertSecret = async () => { throw new Error(`refused ${LEAK}`); };
    provider.setUserAuth('alice', 'strava', { refresh: LEAK });
    await provider.flush();
    expect(JSON.stringify(calls)).not.toContain(LEAK);
  });
});
