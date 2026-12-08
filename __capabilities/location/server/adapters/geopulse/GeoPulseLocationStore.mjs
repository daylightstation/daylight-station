/**
 * GeoPulse as the household location store. The only file that knows GeoPulse
 * URLs, headers and JSON; everything above it speaks Daylight's words (a
 * user, a source, a stay, a named place).
 *
 * Two port implementations share one connection:
 *   - GeoPulseTimelineSource (ILocationTimelineSource): reads.
 *
 * Credentials come per call from the injected `getUserAuth('geopulse', user)`:
 * `{url, token}`. A user without them answers `unconfigured`. The token is sent
 * only as a header and never reaches a log line.
 *
 * Common rules: 7 s timeout, no redirects, the URL must be http(s) with no
 * userinfo. 401/403 answer `unavailable` with `reason: 'auth'`, logged once as
 * `location.store.auth_failed`, and the user's store is not asked again for
 * 5 minutes. 5xx, timeouts and connection errors answer `unavailable` with
 * `retryAfterSeconds: 60`.
 *
 * @module location/adapters/geopulse/GeoPulseLocationStore
 */
import { ILocationTimelineSource } from '../../application/ports/ILocationTimelineSource.mjs';

const TIMEOUT_MS = 7000;
const AUTH_BACKOFF_MS = 5 * 60 * 1000;
const RETRY_AFTER_SECONDS = 60;

/** Shared GeoPulse access for one household: auth lookup, request rules, auth backoff. */
export class GeoPulseConnection {
  #getUserAuth; #http; #now; #logger;
  /** @type {Map<string, number>} user -> epoch ms until which the store is not asked */
  #authRefusedUntil = new Map();

  /**
   * @param {Object} deps
   * @param {(service: string, user: string) => (Object|null|Promise<Object|null>)} deps.getUserAuth
   * @param {{get: Function, post: Function}} deps.httpClient - axios-shaped
   * @param {() => number} [deps.now]
   * @param {Object} [deps.logger]
   */
  constructor({ getUserAuth, httpClient, now = () => Date.now(), logger = console }) {
    if (typeof getUserAuth !== 'function' || !httpClient?.get) {
      throw new TypeError('GeoPulseConnection requires getUserAuth and httpClient');
    }
    this.#getUserAuth = getUserAuth; this.#http = httpClient; this.#now = now; this.#logger = logger;
  }

  /** The current time, as an ISO instant. */
  nowIso() { return new Date(this.#now()).toISOString(); }

  /**
   * The user's GeoPulse account, or an answer explaining why there is none.
   * @returns {Promise<{kind: 'ok', base: URL, token: string, auth: Object} | {kind: 'unconfigured'} | {kind: 'unavailable', reason?: string, retryAfterSeconds?: number}>}
   */
  async account(user) {
    let auth;
    try {
      auth = await this.#getUserAuth('geopulse', user);
    } catch {
      return { kind: 'unavailable', retryAfterSeconds: RETRY_AFTER_SECONDS };
    }
    if (!auth?.url || !auth?.token) return { kind: 'unconfigured' };
    let base;
    try {
      base = new URL(auth.url);
    } catch {
      return { kind: 'unavailable', reason: 'config' };
    }
    if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password) {
      return { kind: 'unavailable', reason: 'config' };
    }
    const refusedUntil = this.#authRefusedUntil.get(user) ?? 0;
    if (this.#now() < refusedUntil) {
      return { kind: 'unavailable', reason: 'auth', retryAfterSeconds: Math.ceil((refusedUntil - this.#now()) / 1000) };
    }
    return { kind: 'ok', base, token: String(auth.token), auth };
  }

  /** GET with the read key header. Resolves `{ok: true, data}` or a failure answer. */
  async get(user, account, path, params) {
    return this.#request(user, () => this.#http.get(new URL(path, account.base).href, {
      headers: { 'X-API-Key': account.token },
      params, timeout: TIMEOUT_MS, maxRedirects: 0,
    }));
  }

  /** POST JSON with the bearer token. Resolves `{ok: true, data}` or a failure answer. */
  async post(user, account, path, body, { header = 'bearer' } = {}) {
    const headers = header === 'bearer'
      ? { Authorization: `Bearer ${account.token}` }
      : { 'X-API-Key': account.token };
    return this.#request(user, () => this.#http.post(new URL(path, account.base).href, body, {
      headers: { ...headers, 'Content-Type': 'application/json' },
      timeout: TIMEOUT_MS, maxRedirects: 0,
    }));
  }

  async #request(user, send) {
    try {
      const response = await send();
      this.#authRefusedUntil.delete(user);
      return { ok: true, data: response?.data };
    } catch (error) {
      const status = error?.response?.status ?? null;
      if (status === 401 || status === 403) {
        this.#authRefusedUntil.set(user, this.#now() + AUTH_BACKOFF_MS);
        this.#logger.warn?.('location.store.auth_failed', { user, status });
        return { ok: false, status, answer: { kind: 'unavailable', reason: 'auth', retryAfterSeconds: AUTH_BACKOFF_MS / 1000 } };
      }
      if (status === 404 || status === 413) return { ok: false, status, answer: { kind: 'rejected', status } };
      if (status && status >= 400 && status < 500) {
        this.#logger.warn?.('location.store.rejected', { user, status });
        return { ok: false, status, answer: { kind: 'rejected', status } };
      }
      this.#logger.info?.('location.store.unavailable', { user, status, code: error?.code ?? null });
      return { ok: false, status, answer: { kind: 'unavailable', retryAfterSeconds: RETRY_AFTER_SECONDS } };
    }
  }
}

/** Reads from GeoPulse: the newest point. */
export class GeoPulseTimelineSource extends ILocationTimelineSource {
  #connection;

  /** @param {{connection: GeoPulseConnection}} deps */
  constructor({ connection }) {
    super();
    if (!connection) throw new TypeError('GeoPulseTimelineSource requires connection');
    this.#connection = connection;
  }

  async lastPointAt({ user, since, until = null }) {
    const account = await this.#connection.account(user);
    if (account.kind !== 'ok') return account;
    const to = until ?? this.#connection.nowIso();
    const path = await this.#connection.get(user, account, '/api/v1/gps/points/path', { from: since, to });
    if (!path.ok) return unavailableFrom(path.answer);
    if (!Array.isArray(path.data?.segments)) return { kind: 'unavailable' };
    let newest = null;
    for (const segment of path.data.segments) {
      for (const point of Array.isArray(segment) ? segment : []) {
        const ms = Date.parse(point?.timestamp ?? '');
        if (Number.isFinite(ms) && (newest == null || ms > newest)) newest = ms;
      }
    }
    return { kind: 'ok', at: newest == null ? null : new Date(newest).toISOString() };
  }
}

function unavailableFrom(answer) {
  return answer?.kind === 'unavailable' ? answer : { kind: 'unavailable' };
}

/**
 * Build the GeoPulse store adapters over one shared connection.
 * @param {ConstructorParameters<typeof GeoPulseConnection>[0]} deps
 */
export function createGeoPulseStore(deps) {
  const connection = new GeoPulseConnection(deps);
  return { connection, timeline: new GeoPulseTimelineSource({ connection }) };
}
