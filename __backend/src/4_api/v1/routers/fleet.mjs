import express from 'express';

/**
 * The household's own hardware and services (not the screens or speakers), read
 * by the phone's Devices tab, Other (FleetStatusService):
 *   GET /api/v1/fleet/status        every member, its state and when last heard from
 *   GET /api/v1/fleet/:id?q=&hours=  one member's drill-down: what it is, and its
 *                                   newest log events, narrowed by the words in q
 * The log events come from the household log store through this server; the
 * phone never reaches the store itself.
 */
export function createFleetRouter({ fleetStatus }) {
  const router = express.Router();
  router.get('/status', async (req, res, next) => {
    try { res.json({ ok: true, ...(await fleetStatus.status()) }); } catch (err) { next(err); }
  });
  router.get('/:id', async (req, res, next) => {
    try {
      const detail = await fleetStatus.detail(req.params.id, {
        search: typeof req.query.q === 'string' ? req.query.q : '',
        hours: Number(req.query.hours) || 24,
      });
      if (!detail) return res.status(404).json({ ok: false, error: 'not_a_member' });
      res.json({ ok: true, ...detail });
    } catch (err) { next(err); }
  });
  return router;
}
