import express from 'express';

/**
 * /api/v1/scan/phone: the phone's camera scanner (the `/scan` page).
 *
 * GET  /   200 { device, routes }    the signed-in user's phone scanner
 * POST /   { code, scanId, route?, format? }
 *          202 { ok: true, eventId, device }
 *          400 BAD_REQUEST            code empty, over 512 characters or with control
 *                                     characters; scanId not [a-zA-Z0-9_-]{1,128}
 *          401 AUTH_REQUIRED          not signed in
 *          403 NO_SCANNER_FOR_USER    the user owns no `transport: phone` barcode scanner
 *          403 ROUTE_NOT_ALLOWED      the route is not in that scanner's `routes`
 *
 * 202 means the scan entered the barcode ingress, not that it did anything: what
 * it did is broadcast on `barcode-relay` as `{type: 'scan-outcome', eventId, ...}`.
 * The use case (PhoneScanIngress) is wired by composition; this router only reads
 * the request and maps the answer to a status.
 *
 * @param {object} deps
 * @param {{scannerFor: Function, submit: Function}} deps.phoneScanIngress
 * @param {string|null} [deps.householdId] a token from another household is refused
 */
export function createScanPhoneRouter({ phoneScanIngress, householdId = null } = {}) {
  if (typeof phoneScanIngress?.submit !== 'function') throw new Error('createScanPhoneRouter: phoneScanIngress is required');
  const router = express.Router();
  router.use(express.json({ limit: '8kb' }));

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user?.sub || (householdId && req.user.hid && req.user.hid !== householdId)) {
      return res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'Sign in to scan' });
    }
    next();
  });

  router.get('/', (req, res) => {
    const scanner = phoneScanIngress.scannerFor(req.user.sub);
    if (!scanner) return res.status(403).json({ ok: false, code: 'NO_SCANNER_FOR_USER', error: 'No phone scanner is set up for this user' });
    res.json({ ok: true, device: scanner.device, routes: scanner.routes });
  });

  router.post('/', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = phoneScanIngress.submit({
      userId: req.user.sub, code: body.code, scanId: body.scanId, route: body.route, format: body.format,
    });
    if (result.ok) return res.status(202).json({ ok: true, eventId: result.eventId, device: result.device });
    const status = result.code === 'BAD_REQUEST' ? 400 : 403;
    res.status(status).json({ ok: false, code: result.code, error: result.message });
  });

  return router;
}

export default createScanPhoneRouter;
