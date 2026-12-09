// __backend/src/1_adapters/secrets/InfisicalSecretsProvider.mjs

import { ISecretsProvider } from '#system/secrets/ISecretsProvider.mjs';
import { decodeName, decodeValue, encodeName, encodeValue, folderFor, parseFolder } from './secretNames.mjs';

/**
 * Every secret from one Infisical project (layout: secretNames.mjs).
 *
 * Getters stay synchronous: initialize() loads every folder into memory, a
 * periodic reload picks up edits made in Infisical, and a failed reload keeps
 * the values in effect. Nothing is ever cached to disk.
 *
 * Infisical unreachable at boot: initialize() returns after bootTimeoutMs with
 * nothing loaded (status 'unavailable'), keeps retrying, and getters answer
 * from `fallback` (a file provider, during migration only) or null.
 *
 * Logs carry scopes, service names and folder names. Never a value.
 */

export const DEFAULT_BOOT_TIMEOUT_MS = 5000;
export const DEFAULT_RETRY_DELAY_MS = 60_000;
export const DEFAULT_RELOAD_INTERVAL_MS = 300_000;
export const DEFAULT_REFRESH_INTERVAL_MS = 30_000;

function leafStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) leafStrings(v, out);
  return out;
}

function describeCause(err) {
  if (!err) return 'unknown';
  if (err.name === 'AbortError' || err.name === 'TimeoutError' || err.message === 'timeout') return 'timeout';
  if (err.name === 'InfisicalError') return err.message;
  const code = err.cause?.code ?? err.code;
  return `${err.name || 'Error'}${code ? ` ${code}` : ''}`;
}

function clone(v) {
  return v && typeof v === 'object' ? structuredClone(v) : v;
}

function emptyData() {
  return { secrets: {}, system: {}, households: {}, users: {} };
}

export class InfisicalSecretsProvider extends ISecretsProvider {
  #client;
  #logger;
  #fallback;
  #defaultHouseholdId;
  #bootTimeoutMs;
  #retryDelayMs;
  #reloadIntervalMs;
  #refreshIntervalMs;
  #setTimer;
  #now;

  #data = emptyData();
  #state = 'unavailable';
  #loadedAt = null;
  #lastCause = null;
  #readLogged = new Set();
  #fallbackLogged = new Set();
  #ignoredLogged = new Set();
  #lastFolderRefresh = new Map();
  #inflightFolder = new Map();

  /**
   * @param {object} opts
   * @param {object} opts.client - InfisicalClient (listFolders, listSecrets, upsertSecret, deleteSecret)
   * @param {object} [opts.logger]
   * @param {import('#system/secrets/ISecretsProvider.mjs').ISecretsProvider|null} [opts.fallback]
   * @param {string} [opts.defaultHouseholdId='default']
   * @param {number} [opts.bootTimeoutMs]
   * @param {number} [opts.retryDelayMs]
   * @param {number} [opts.reloadIntervalMs] - full reload period while ready
   * @param {number} [opts.refreshIntervalMs] - refreshHouseholdAuth rate limit per folder
   * @param {Function} [opts.setTimer] - (fn, ms) => handle; defaults to an unref'd setTimeout
   * @param {() => number} [opts.now]
   */
  constructor({
    client, logger = null, fallback = null, defaultHouseholdId = 'default',
    bootTimeoutMs = DEFAULT_BOOT_TIMEOUT_MS, retryDelayMs = DEFAULT_RETRY_DELAY_MS,
    reloadIntervalMs = DEFAULT_RELOAD_INTERVAL_MS, refreshIntervalMs = DEFAULT_REFRESH_INTERVAL_MS,
    setTimer, now = () => Date.now(),
  } = {}) {
    super();
    if (!client) throw new Error('InfisicalSecretsProvider requires a client');
    this.#client = client;
    this.#logger = logger;
    this.#fallback = fallback;
    this.#defaultHouseholdId = defaultHouseholdId;
    this.#bootTimeoutMs = bootTimeoutMs;
    this.#retryDelayMs = retryDelayMs;
    this.#reloadIntervalMs = reloadIntervalMs;
    this.#refreshIntervalMs = refreshIntervalMs;
    this.#setTimer = setTimer ?? ((fn, ms) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return t;
    });
    this.#now = now;
    this.#client.addSensitiveSource?.(() => leafStrings(this.#data));
  }

  // ─── Lifecycle ──────────────────────────────────────

  async initialize() {
    await this.#fallback?.initialize?.();
    const ok = await this.#loadWithTimeout('boot');
    this.#schedule(ok);
  }

  status() {
    return { state: this.#state, loadedAt: this.#loadedAt, lastCause: this.#lastCause };
  }

  #schedule(lastOk) {
    const ms = lastOk || this.#state === 'ready' ? this.#reloadIntervalMs : this.#retryDelayMs;
    this.#setTimer(async () => {
      const ok = await this.#loadWithTimeout(this.#state === 'ready' ? 'reload' : 'retry');
      this.#schedule(ok);
    }, ms);
  }

  async #loadWithTimeout(attempt) {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => { controller.abort(); resolve('timeout'); }, this.#bootTimeoutMs);
      timer.unref?.();
    });
    let result;
    try {
      result = await Promise.race([this.#loadAll(controller.signal).then(() => 'ok', (err) => err), deadline]);
    } finally {
      clearTimeout(timer);
    }
    if (result === 'ok') {
      const wasReady = this.#state === 'ready';
      this.#state = 'ready';
      this.#loadedAt = this.#now();
      this.#lastCause = null;
      if (!wasReady) this.#logger?.info?.('secrets.infisical.loaded', { attempt, ...this.#counts() });
      return true;
    }
    this.#lastCause = result === 'timeout' ? 'timeout' : describeCause(result);
    this.#logger?.warn?.('secrets.infisical.load_failed', { attempt, cause: this.#lastCause, state: this.#state });
    return false;
  }

  #counts() {
    const n = (o) => Object.keys(o).length;
    return {
      system: n(this.#data.system),
      secrets: n(this.#data.secrets),
      households: n(this.#data.households),
      users: n(this.#data.users),
    };
  }

  async #loadAll(signal) {
    const next = emptyData();
    for (const folder of await this.#client.listFolders({ path: '/', signal })) {
      const where = parseFolder(folder);
      if (!where) {
        if (!this.#ignoredLogged.has(folder)) {
          this.#ignoredLogged.add(folder);
          this.#logger?.info?.('secrets.infisical.folder_ignored', { folder });
        }
        continue;
      }
      const entries = await this.#client.listSecrets({ path: `/${folder}`, signal });
      this.#place(next, where, this.#decodeFolder(folder, entries));
    }
    this.#data = next;
  }

  /** @returns {{services: object, flat: object}} */
  #decodeFolder(folder, entries) {
    const services = {};
    const flat = {};
    for (const { name, value } of entries) {
      let decoded;
      try {
        decoded = decodeValue(value);
      } catch {
        this.#logger?.warn?.('secrets.infisical.value_undecodable', { folder, name });
        continue;
      }
      const parsed = decodeName(name);
      if (parsed.flatKey) flat[parsed.flatKey] = decoded;
      else (services[parsed.service] ??= {})[parsed.field] = decoded;
    }
    return { services, flat };
  }

  #place(data, where, { services, flat }) {
    if (where.scope === 'system') {
      Object.assign(data.system, services);
      Object.assign(data.secrets, flat);
    } else if (where.scope === 'household') {
      data.households[where.householdId] = services;
    } else {
      data.users[where.username] = services;
    }
  }

  // ─── Reads ──────────────────────────────────────────

  #read(scope, service, fromInfisical, fromFallback) {
    if (fromInfisical !== undefined && fromInfisical !== null) {
      this.#noteRead(scope, service, 'infisical');
      return clone(fromInfisical);
    }
    const fb = this.#fallback ? fromFallback() : null;
    if (fb !== undefined && fb !== null) {
      const key = `${scope}/${service}`;
      if (!this.#fallbackLogged.has(key)) {
        this.#fallbackLogged.add(key);
        this.#logger?.warn?.('secrets.fallback.read', { scope, service });
      }
      this.#noteRead(scope, service, 'file');
      return fb;
    }
    return null;
  }

  #noteRead(scope, service, source) {
    const key = `${scope}/${service}`;
    if (this.#readLogged.has(key)) return;
    this.#readLogged.add(key);
    this.#logger?.info?.('secrets.read.first', { scope, service, source });
  }

  getSecret(key) {
    return this.#read('secrets', key, this.#data.secrets[key], () => this.#fallback.getSecret(key));
  }

  getSystemAuth(platform, key) {
    return this.#read('system', platform, this.#data.system[platform]?.[key], () => this.#fallback.getSystemAuth(platform, key));
  }

  getUserAuth(username, service) {
    return this.#read('user', service, this.#data.users[username]?.[service], () => this.#fallback.getUserAuth(username, service));
  }

  getHouseholdAuth(householdId, service) {
    return this.#read('household', service, this.#data.households[householdId]?.[service],
      () => this.#fallback.getHouseholdAuth(householdId, service));
  }

  householdAuthSource(householdId, service) {
    return this.#data.households[householdId]?.[service] ? 'infisical' : 'file';
  }

  /**
   * Re-read one household's folder now (e.g. a device token was just changed
   * in Infisical). Single-flight and rate-limited per folder.
   * @returns {Promise<{refreshed: boolean, reason?: string}>}
   */
  refreshHouseholdAuth(householdId /* , service */) {
    const folder = folderFor('household', { householdId });
    const running = this.#inflightFolder.get(folder);
    if (running) return running;
    const at = this.#now();
    if (at - (this.#lastFolderRefresh.get(folder) ?? -Infinity) < this.#refreshIntervalMs) {
      return Promise.resolve({ refreshed: false, reason: 'rate_limited' });
    }
    this.#lastFolderRefresh.set(folder, at);
    const run = (async () => {
      try {
        const entries = await this.#client.listSecrets({ path: folder });
        this.#data.households[householdId] = this.#decodeFolder(folder.slice(1), entries).services;
        return { refreshed: true };
      } catch (err) {
        this.#logger?.warn?.('secrets.infisical.refresh_failed', { folder, cause: describeCause(err) });
        return { refreshed: false, reason: 'failed' };
      }
    })().finally(() => this.#inflightFolder.delete(folder));
    this.#inflightFolder.set(folder, run);
    return run;
  }
}

export default InfisicalSecretsProvider;
