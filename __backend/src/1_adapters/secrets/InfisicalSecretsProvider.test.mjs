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
