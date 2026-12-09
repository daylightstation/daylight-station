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

// ─── Fix wave (final review 2026-12-09) ──────────────────────────────────

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function httpError(status, extra = {}) {
  return Object.assign(new Error(`write failed: HTTP ${status}`), { name: 'InfisicalError', status, ...extra });
}

describe('InfisicalSecretsProvider — flush result (I1, M11)', () => {
  it('flush_resolves_pending_count: 0 when everything landed', async () => {
    const { provider } = build();
    await provider.initialize();
    provider.setUserAuth('alice', 'strava', { refresh: 'r2' });
    expect(await provider.flush()).toEqual({ pending: 0 });
    expect(await provider.flush()).toEqual({ pending: 0 });
  });

  it('flush_resolves_pending_count: n when it gave up', async () => {
    const { provider, client } = build({ flushTimeoutMs: 20 });
    await provider.initialize();
    client.state.down = true;
    provider.setUserAuth('alice', 'strava', { refresh: 'x' });
    expect(await provider.flush()).toEqual({ pending: 1 });
  });

  it('flush_honours_timeoutMs_option', async () => {
    const { provider, client } = build({ flushTimeoutMs: 60_000 });
    await provider.initialize();
    client.state.down = true;
    provider.setUserAuth('alice', 'strava', { refresh: 'x' });
    const started = Date.now();
    expect(await provider.flush({ timeoutMs: 20 })).toEqual({ pending: 1 });
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('InfisicalSecretsProvider — reload vs completed write (I4, M1)', () => {
  it('reload_overlapping_completed_write_keeps_new_value', async () => {
    const { provider, client, timers } = build();
    await provider.initialize();
    const gate = deferred();
    const reached = deferred();
    const realList = client.listSecrets;
    client.listSecrets = async (args) => {
      if (args.path === '/user_alice') { reached.resolve(); await gate.promise; }
      return realList(args);
    };
    const reload = timers.runAll(); // /system and /household already snapshotted when /user_alice blocks
    await reached.promise;
    provider.setSystemAuth('openai', 'api_key', 'sk-2');
    await provider.flush();
    gate.resolve();
    await reload;
    expect(provider.getSystemAuth('openai', 'api_key')).toBe('sk-2');
    // and the next write diffs against what Infisical really holds
    client.state.calls.length = 0;
    provider.setSystemAuth('openai', 'api_key', 'sk-2');
    await provider.flush();
    expect(client.state.calls.filter((c) => c.startsWith('upsert'))).toEqual([]);
  });

  it('refreshHouseholdAuth_keeps_a_pending_write (M1)', async () => {
    const { provider, client } = build();
    await provider.initialize();
    client.upsertSecret = async () => { throw new Error('write refused'); };
    provider.setHouseholdAuth('default', 'plex', { token: 'pending-new' });
    await tick();
    expect(await provider.refreshHouseholdAuth('default', 'plex')).toEqual({ refreshed: true });
    expect(provider.getHouseholdAuth('default', 'plex')).toEqual({ token: 'pending-new' });
  });

  it('refreshHouseholdAuth_overlapping_completed_write_keeps_new_value', async () => {
    const { provider, client } = build();
    await provider.initialize();
    const gate = deferred();
    const reached = deferred();
    const realList = client.listSecrets;
    client.listSecrets = async (args) => {
      const snapshot = await realList(args);
      reached.resolve();
      await gate.promise;
      return snapshot;
    };
    const refresh = provider.refreshHouseholdAuth('default', 'plex');
    await reached.promise;
    provider.setHouseholdAuth('default', 'plex', { token: 'written-during-refresh' });
    await provider.flush();
    gate.resolve();
    await refresh;
    expect(provider.getHouseholdAuth('default', 'plex')).toEqual({ token: 'written-during-refresh' });
  });
});

describe('InfisicalSecretsProvider — permanent write failures (I7)', () => {
  it('a_403_is_rejected_not_retried', async () => {
    const { provider, client, calls, timers } = build({ flushTimeoutMs: 5000 });
    await provider.initialize();
    client.upsertSecret = async () => { throw httpError(403); };
    provider.setUserAuth('alice', 'strava', { refresh: 'denied' });
    const started = Date.now();
    expect(await provider.flush()).toEqual({ pending: 0 });
    expect(Date.now() - started).toBeLessThan(1000);
    const rejected = calls.filter((c) => c.event === 'secrets.write.rejected');
    expect(rejected).toEqual([{ level: 'error', event: 'secrets.write.rejected', data: { scope: 'user', service: 'strava', status: 403 } }]);
    expect(calls.some((c) => c.event === 'secrets.write.retry')).toBe(false);
    expect(provider.status().rejectedWrites).toBe(1);
    expect(timers.pending.filter((t) => t.ms <= 300_000 && t.ms !== 300_000).length).toBe(0);
  });

  it('a_secret_name_error_is_rejected', async () => {
    const { provider, calls } = build();
    await provider.initialize();
    provider.setUserAuth('alice', 'strava', { '': 'no-field-name' });
    expect(await provider.flush()).toEqual({ pending: 0 });
    expect(calls.find((c) => c.event === 'secrets.write.rejected')?.data).toEqual({ scope: 'user', service: 'strava', cause: 'SecretNameError' });
  });

  it('429_401_408_stay_transient', async () => {
    for (const status of [401, 408, 429, 500]) {
      const { provider, client, calls } = build({ flushTimeoutMs: 20 });
      await provider.initialize();
      client.upsertSecret = async () => { throw httpError(status); };
      provider.setUserAuth('alice', 'strava', { refresh: 'later' });
      expect(await provider.flush()).toEqual({ pending: 1 });
      expect(calls.some((c) => c.event === 'secrets.write.retry')).toBe(true);
      expect(calls.some((c) => c.event === 'secrets.write.rejected')).toBe(false);
    }
  });

  it('a_missing_folder_is_created_once_then_the_write_lands', async () => {
    const { provider, client } = build();
    await provider.initialize();
    const realUpsert = client.upsertSecret;
    client.upsertSecret = async (args) => {
      if (!client.folders[args.path]) throw httpError(404, { reason: 'folder_missing' });
      return realUpsert(args);
    };
    client.createFolder = vi.fn(async ({ name, path }) => { client.folders[`${path === '/' ? '' : path}/${name}`] = {}; });
    provider.setUserAuth('bob', 'strava', { refresh: 'first' });
    expect(await provider.flush()).toEqual({ pending: 0 });
    expect(client.createFolder).toHaveBeenCalledTimes(1);
    expect(client.createFolder).toHaveBeenCalledWith({ name: 'user_bob', path: '/' });
    expect(client.folders['/user_bob']).toEqual({ strava__refresh: 'first' });
  });

  it('a_folder_that_stays_missing_is_rejected', async () => {
    const { provider, client, calls } = build();
    await provider.initialize();
    client.upsertSecret = async () => { throw httpError(404, { reason: 'folder_missing' }); };
    client.createFolder = vi.fn(async () => {});
    provider.setUserAuth('bob', 'strava', { refresh: 'first' });
    expect(await provider.flush()).toEqual({ pending: 0 });
    expect(client.createFolder).toHaveBeenCalledTimes(1);
    expect(calls.find((c) => c.event === 'secrets.write.rejected')?.data).toEqual({ scope: 'user', service: 'strava', status: 404 });
  });
});

describe('InfisicalSecretsProvider — outage at boot (I8)', () => {
  it('default_boot_timeout_is_15s', async () => {
    const mod = await import('./InfisicalSecretsProvider.mjs');
    expect(mod.DEFAULT_BOOT_TIMEOUT_MS).toBe(15_000);
  });

  it('retry_backoff_5s_doubling_cap_60s', async () => {
    const { provider, client, timers } = build();
    client.state.down = true;
    await provider.initialize();
    const delays = [];
    for (let i = 0; i < 6; i++) {
      delays.push(timers.pending[0].ms);
      await timers.runAll();
    }
    expect(delays).toEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000]);
  });

  it('logs_reads_missed_while_unavailable_and_names_them_on_recovery', async () => {
    const { provider, client, timers, calls } = build();
    client.state.down = true;
    await provider.initialize();
    expect(provider.getUserAuth('alice', 'strava')).toBeNull();
    expect(provider.getUserAuth('alice', 'strava')).toBeNull();
    expect(provider.getHouseholdAuth('default', 'plex')).toBeNull();
    const misses = calls.filter((c) => c.event === 'secrets.read.miss_while_unavailable');
    expect(misses.map((c) => c.data)).toEqual([{ scope: 'user', service: 'strava' }, { scope: 'household', service: 'plex' }]);
    client.state.down = false;
    await timers.runAll();
    expect(calls.find((c) => c.event === 'secrets.infisical.recovered')?.data).toEqual({ missedReads: ['user/strava', 'household/plex'] });
    expect(JSON.stringify(calls)).not.toContain(LEAK);
  });
});

describe('InfisicalSecretsProvider — readUserAuthFresh (I2)', () => {
  it('re-lists the user folder and returns the value changed in Infisical', async () => {
    let t = 0;
    const { provider, client } = build({ now: () => t });
    await provider.initialize();
    client.folders['/user_alice'].strava__refresh = 'rotated-elsewhere';
    expect(await provider.readUserAuthFresh('alice', 'strava')).toEqual({ refresh: 'rotated-elsewhere', expires_at: 1700000000 });
    expect(provider.getUserAuth('alice', 'strava').refresh).toBe('rotated-elsewhere');
  });

  it('is rate-limited per folder (30 s) and then answers from memory', async () => {
    let t = 0;
    const { provider, client } = build({ now: () => t });
    await provider.initialize();
    await provider.readUserAuthFresh('alice', 'strava');
    client.folders['/user_alice'].strava__refresh = 'later-edit';
    client.state.calls.length = 0;
    t += 1000;
    expect((await provider.readUserAuthFresh('alice', 'strava')).refresh).toBe('r1');
    expect(client.state.calls).toEqual([]);
    t += 30_000;
    expect((await provider.readUserAuthFresh('alice', 'strava')).refresh).toBe('later-edit');
  });

  it('keeps a pending write over what it re-read', async () => {
    const { provider, client } = build();
    await provider.initialize();
    client.upsertSecret = async () => { throw new Error('write refused'); };
    provider.setUserAuth('alice', 'strava', { refresh: 'mine' });
    await tick();
    expect(await provider.readUserAuthFresh('alice', 'strava')).toEqual({ refresh: 'mine' });
  });

  it('a failed re-read answers from memory', async () => {
    const { provider, client } = build();
    await provider.initialize();
    client.state.down = true;
    expect((await provider.readUserAuthFresh('alice', 'strava')).refresh).toBe('r1');
  });
});
