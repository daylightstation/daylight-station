/**
 * Location HTTP API, mounted at /api/v1/location. Receives wired use cases
 * from the capability's composition; imports none.
 *
 * Every answer carries `Cache-Control: private, no-store`. Errors are
 * `{ok: false, error, message, retryAfterSeconds?}`; a 503 also sets `Retry-After`.
 *
 * Reference: __docs/reference/integrations/location.md
 *
 * @module location/api/locationRouter
 */
import express from 'express';
import { asyncHandler } from '#system/http/middleware/index.mjs';

const BEARER = /^Bearer\s+(\S+)$/i;

function bearerToken(req) {
  const header = req.get?.('authorization') ?? req.headers?.authorization;
  return typeof header === 'string' ? BEARER.exec(header.trim())?.[1] ?? null : null;
}

function queryUser(req) {
  const user = req.query?.user;
  return typeof user === 'string' && user ? user : null;
}

function fail(res, status, error, message, extra = {}) {
  if (extra.retryAfterSeconds) res.set('Retry-After', String(extra.retryAfterSeconds));
  return res.status(status).json({ ok: false, error, message, ...extra });
}

const DEVICE_MESSAGES = {
  device_token_invalid: 'This phone must send its own device token',
  device_not_allowed: 'This device may not send location for this user',
};

/**
 * @param {Object} deps
 * @param {{execute: Function}} deps.authorizeDevice - AuthorizeLocationDevice
 * @param {{execute: Function}} deps.ingestPoints - IngestPoints
 */
export function createLocationRouter({ authorizeDevice, ingestPoints }) {
  if (!authorizeDevice || !ingestPoints) throw new TypeError('createLocationRouter requires authorizeDevice and ingestPoints');
  const router = express.Router();

  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  /** A phone's device credential, checked before the body is looked at. */
  function phoneCaller(req, res) {
    const verdict = authorizeDevice.execute({
      device: req.get?.('x-daylight-device') ?? null, token: bearerToken(req), user: queryUser(req),
    });
    if (verdict.ok) return verdict;
    fail(res, verdict.status, verdict.error, DEVICE_MESSAGES[verdict.error] ?? 'Refused', { reason: verdict.reason });
    return null;
  }

  /**
   * POST /points?user=<u> (phone only): one batch of positions and geofence events.
   * 200 stored or duplicate; 400/413 a broken batch; 422 some points refused (the
   * rest stored); 401/403 the device; 503 the store or ledger, try again later.
   */
  router.post('/points', asyncHandler(async (req, res) => {
    const caller = phoneCaller(req, res);
    if (!caller) return undefined;
    const outcome = await ingestPoints.execute({ user: caller.user, body: req.body });
    switch (outcome.kind) {
      case 'invalid':
        return fail(res, outcome.error === 'too_large' ? 413 : 400, outcome.error, outcome.message, { rejected: [] });
      case 'duplicate':
        return res.status(200).json({ ok: true, batchId: outcome.batchId, duplicate: true });
      case 'stored':
        if (outcome.rejected.length) {
          return fail(res, 422, 'invalid_batch', 'Some points were refused; the rest were stored', {
            batchId: outcome.batchId, stored: true, store: outcome.store, rejected: outcome.rejected,
          });
        }
        return res.status(200).json({ ok: true, batchId: outcome.batchId, stored: true, duplicate: false, store: outcome.store });
      case 'store_unconfigured':
        return fail(res, 503, 'store_unconfigured', 'The location store is not set up for this user yet', { retryAfterSeconds: outcome.retryAfterSeconds });
      case 'store_unavailable':
        return fail(res, 503, 'store_unavailable', 'The location store is not answering', { retryAfterSeconds: outcome.retryAfterSeconds });
      case 'ledger_unavailable':
        return fail(res, 503, 'ledger_unavailable', 'The ingest ledger could not be read or written', { retryAfterSeconds: outcome.retryAfterSeconds });
      default:
        return fail(res, 503, 'store_unavailable', 'Unexpected ingest outcome', { retryAfterSeconds: 60 });
    }
  }));

  return router;
}

export default createLocationRouter;
