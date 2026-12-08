import express from 'express';

/**
 * GET /api/v1/fleet/status: the household's own hardware and services (not the
 * screens or speakers), each with its state and when it was last heard from
 * (FleetStatusService). Read by the phone's Devices tab, Other.
 */
export function createFleetRouter({ fleetStatus }) {
  const router = express.Router();
  router.get('/status', (req, res) => res.json({ ok: true, ...fleetStatus.status() }));
  return router;
}
