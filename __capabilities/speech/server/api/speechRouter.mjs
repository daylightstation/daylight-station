/**
 * Speech API: `GET /clip?text=…` answers the household voice saying `text`.
 *
 * The clip is immutable for its URL (the same words in the same voice are
 * the same audio), so browsers and the Portal's WebView may keep it. A voice
 * change answers new audio only once the server is configured anew; kept
 * browser copies of an old voice are an accepted cost.
 *
 * 400: a line that cannot be spoken. 503: no voice configured, or the
 * provider is down. Both answer at once; the screen shows its words anyway.
 */
import express from 'express';
import { asyncHandler } from '#system/http/middleware/index.mjs';

/**
 * @param {object} deps
 * @param {{execute: (input: {text: string}) => Promise<{audio: Uint8Array, contentType: string, fromCache: boolean}>}|null} deps.getSpokenClip
 *   null when speech is not configured
 */
export function createSpeechRouter({ getSpokenClip = null } = {}) {
  const router = express.Router();

  router.get('/clip', asyncHandler(async (req, res) => {
    if (!getSpokenClip) {
      res.status(503).set('Cache-Control', 'no-store').json({ error: 'speech_unavailable', message: 'No voice is configured.' });
      return;
    }
    const text = typeof req.query.text === 'string' ? req.query.text : '';
    try {
      const clip = await getSpokenClip.execute({ text });
      res.status(200)
        .set('Content-Type', clip.contentType)
        .set('Cache-Control', 'public, max-age=31536000, immutable')
        .set('X-Speech-Cache', clip.fromCache ? 'hit' : 'miss')
        .send(Buffer.from(clip.audio));
    } catch (err) {
      if (err?.code === 'INVALID_SPOKEN_LINE') {
        res.status(400).set('Cache-Control', 'no-store').json({ error: 'invalid_line', reason: err.reason ?? null, message: err.message });
        return;
      }
      if (err?.code === 'SPEECH_UNAVAILABLE') {
        res.status(503).set('Cache-Control', 'no-store').json({ error: 'speech_unavailable', message: err.message });
        return;
      }
      throw err;
    }
  }));

  return router;
}

export default createSpeechRouter;
