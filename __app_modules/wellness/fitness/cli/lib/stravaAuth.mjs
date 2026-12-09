/**
 * Strava OAuth + API client, shared by every `strava` subcommand.
 *
 * Before consolidation this refresh-and-persist logic existed in three
 * independent copies (`strava.cli.mjs`, `scripts/backfill-strava-calories.mjs`,
 * `scripts/session-to-strava.mjs`), each able to drift from the others and
 * from `StravaClientAdapter`. This is the single copy.
 *
 * Credentials come from the configured secrets provider (YAML, encrypted
 * files or Infisical), never from the files directly:
 *   system auth `strava`     client_id, client_secret
 *   user auth `strava`       refresh, access_token, expires_at (written back on refresh)
 *
 * @module cli/lib/fitness/stravaAuth
 */

import { CliError } from "./context.mjs";
import { saveUserAuthOrFail } from './secretsWrite.mjs';
import { openSecrets } from '#composition/secrets/openSecrets.mjs';
import { parseStravaJson } from "../../server/adapters/strava/stravaJson.mjs";

export const STRAVA_BASE = 'https://www.strava.com';

/**
 * The secrets service for this CLI run (opened once, kept on ctx).
 * @param {Object} ctx - from `getContext()`
 */
export async function secretsFor(ctx) {
  ctx.secrets ??= await openSecrets({ dataDir: ctx.dataDir });
  return ctx.secrets;
}

/**
 * @param {Object} ctx
 * @returns {Promise<{client_id: string|number, client_secret: string}>}
 */
export async function loadSystemAuth(ctx) {
  const secrets = await secretsFor(ctx);
  const data = {
    client_id: secrets.getSystemAuth('strava', 'client_id'),
    client_secret: secrets.getSystemAuth('strava', 'client_secret'),
  };
  if (!data.client_id || !data.client_secret) {
    throw new CliError('Strava system auth missing client_id/client_secret (system auth "strava")');
  }
  return data;
}

/**
 * @param {Object} ctx
 * @param {string} [username] - defaults to `ctx.username`
 * @returns {Promise<{refresh: string, access_token?: string, expires_at?: number, updated_at?: string}>}
 */
export async function loadUserAuth(ctx, username = ctx.username) {
  const secrets = await secretsFor(ctx);
  const data = secrets.getUserAuth('strava', username);
  if (!data?.refresh) {
    throw new CliError(`User auth missing refresh token (user "${username}", service "strava")`);
  }
  return data;
}

/**
 * Return a valid access token, refreshing and persisting it when the stored
 * one is within 60s of expiry (or when `force` is set).
 *
 * @param {Object} ctx
 * @param {Object} [opts]
 * @param {boolean} [opts.force=false]
 * @param {string} [opts.username]
 * @returns {Promise<{refresh: string, access_token: string, expires_at: number, updated_at: string}>}
 */
export async function refreshIfNeeded(ctx, { force = false, username } = {}) {
  const user = username ?? ctx.username;
  const auth = await loadUserAuth(ctx, user);
  const now = Math.floor(Date.now() / 1000);

  if (!force && auth.access_token && auth.expires_at && now < auth.expires_at - 60) {
    return auth;
  }

  const sys = await loadSystemAuth(ctx);
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: auth.refresh,
    client_id: String(sys.client_id),
    client_secret: sys.client_secret,
  });

  const res = await fetch(`${STRAVA_BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    throw new CliError(`Token refresh failed (${res.status}): ${await res.text()}`);
  }

  const data = await res.json();
  const updated = {
    refresh: data.refresh_token || auth.refresh,
    access_token: data.access_token,
    expires_at: data.expires_at,
    updated_at: new Date().toISOString(),
  };

  // Strava has already rotated the refresh token: a write that did not land fails loudly.
  await saveUserAuthOrFail(await secretsFor(ctx), user, 'strava', updated);
  return updated;
}

/**
 * Call the Strava v3 API with a fresh token. Returns parsed JSON (or raw text
 * for non-JSON responses, or `null` for 204).
 *
 * @param {Object} ctx
 * @param {string} endpoint - path below `/api/v3`, e.g. `/athlete/activities?...`
 * @param {Object} [opts] - fetch options; `opts.username` selects the auth file
 * @returns {Promise<any>}
 */
export async function stravaApi(ctx, endpoint, opts = {}) {
  const { username, ...fetchOpts } = opts;
  const auth = await refreshIfNeeded(ctx, { username });

  const res = await fetch(`${STRAVA_BASE}/api/v3${endpoint}`, {
    ...fetchOpts,
    headers: {
      Authorization: `Bearer ${auth.access_token}`,
      ...(fetchOpts.headers || {}),
    },
  });

  if (res.status === 204) return null;

  const ct = res.headers.get('content-type') || '';
  // parseStravaJson, not res.json(): ids above 2^53 must keep their digits.
  const text = await res.text();
  const body = ct.includes('application/json') ? parseStravaJson(text) : text;

  if (!res.ok) {
    const detail = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
    throw new CliError(`${fetchOpts.method || 'GET'} ${endpoint} failed (${res.status}):\n${detail}`);
  }

  return body;
}

/**
 * Shorthand for callers that need to drive `fetch` themselves (multipart
 * uploads, streaming) but still want the shared refresh behavior.
 *
 * @param {Object} ctx
 * @param {Object} [opts]
 * @returns {Promise<string>}
 */
export async function getAccessToken(ctx, opts = {}) {
  const auth = await refreshIfNeeded(ctx, opts);
  return auth.access_token;
}
