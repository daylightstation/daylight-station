import express from 'express';
import { asyncHandler } from '#system/http/middleware/index.mjs';

/**
 * Playback settings: which rate, quality and auto-adjust apply to one item for
 * one viewer, and remembering an explicit choice
 * (see __docs/reference/player/playback-quality.md, "Playback context").
 *
 * GET  /api/v1/playback-settings?contentId=&intent=&network=&listId=
 *   -> 200 { context, settings }
 * POST /api/v1/playback-settings/choice
 *   { contentId, intent?, listId?, scope?, choice: { playbackRate?, quality?, autoAdjust? } }
 *   -> 200 { saved: true, context, scope, values } | { saved: false, reason }
 *
 * The router only says who is asking; the use cases validate (ValidationError -> 400
 * through the error middleware).
 *
 * Who is asking:
 * - deviceId: the X-Daylight-Device header only. The deviceResolver's User-Agent
 *   fallback is not a device identity, and must not be looked up as an owner.
 * - participantId: a signed-in person. A declared screen's viewer (`screen:<name>`)
 *   is not a person, so it is dropped and the device's owner decides instead.
 *
 * @param {object} deps
 * @param {{execute: Function}} deps.resolvePlaybackSettings
 * @param {{execute: Function}} deps.recordPlaybackChoice
 * @param {(req) => ({participant_id?: string}|null|Promise<...>)} [deps.viewerForRequest]
 */
export function createPlaybackSettingsRouter({ resolvePlaybackSettings, recordPlaybackChoice, viewerForRequest = () => null, logger = null }) {
  const router = express.Router();

  const who = async (req) => {
    const deviceId = req.deviceIdSource === 'header' && typeof req.deviceId === 'string' ? req.deviceId : null;
    const participant = (await viewerForRequest(req))?.participant_id ?? null;
    const participantId = typeof participant === 'string' && !participant.startsWith('screen:') ? participant : null;
    return { deviceId, participantId };
  };

  router.get('/', asyncHandler(async (req, res) => {
    const { contentId, intent, network, listId } = req.query;
    if (typeof contentId !== 'string' || !contentId) return res.status(400).json({ error: 'contentId is required' });
    const one = (v) => (typeof v === 'string' && v ? v : null);
    res.json(await resolvePlaybackSettings.execute({
      contentId, intent: one(intent), network: one(network), listId: one(listId), ...(await who(req)),
    }));
  }));

  router.post('/choice', asyncHandler(async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const { contentId, intent = null, listId = null, scope, choice } = body;
    if (!contentId || !choice) return res.status(400).json({ error: 'contentId and choice are required' });
    const result = await recordPlaybackChoice.execute({
      contentId, intent, listId, ...(scope != null ? { scope } : {}), choice, ...(await who(req)),
    });
    logger?.debug?.('playback.settings.choice.response', { contentId, saved: result?.saved, reason: result?.reason ?? null });
    res.json(result);
  }));

  return router;
}

export default createPlaybackSettingsRouter;
