// dashStreamUrl.js — URL rewriting helpers for VideoPlayer.jsx's dash.js
// hard-reset path, split out so Fast Refresh can hot-reload the player
// component on its own.

/**
 * Append or replace a cache-buster query param on a URL.
 * Used by hardReset to force dash.js to re-fetch the MPD manifest,
 * which causes the backend proxy to mint a fresh Plex transcode session.
 * Works on absolute and relative URLs. Idempotent with respect to an
 * existing _refresh param. Preserves URL fragments (#anchor).
 */
export function appendRefreshParam(url, nonce) {
  if (!url) return url;
  const hashIndex = url.indexOf('#');
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : '';
  // Strip any existing _refresh=<value>, whether it's the first/middle/last param.
  // After stripping, also clean up an orphaned '?' or trailing '&'.
  const stripped = base
    .replace(/([?&])_refresh=[^&]*&/g, '$1')  // middle or first-of-many
    .replace(/[?&]_refresh=[^&]*$/g, '')       // last
    .replace(/\?$/, '');                        // orphaned '?' after strip
  const sep = stripped.includes('?') ? '&' : '?';
  return `${stripped}${sep}_refresh=${nonce}${hash}`;
}

/**
 * Rewrite (or add) the stream request's `start=` (start position, in seconds,
 * GET /api/v1/stream/:contentId). Critical for recovering a far-forward-seek stall:
 * a plain URL refresh re-mints the transcode at the ORIGINAL start, so the seek
 * target is still past the transcoder's head and stalls again. Pointing start at
 * the seek target makes Plex transcode FROM there, so the seeked position is
 * immediately available. Preserves other params + fragment. No-op for a
 * non-positive/NaN start.
 */
export function withStartParam(url, startSec) {
  if (!url || !Number.isFinite(startSec) || startSec <= 0) return url;
  const start = Math.floor(startSec);
  const hashIndex = url.indexOf('#');
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : '';
  if (/[?&]start=/.test(base)) {
    return `${base.replace(/([?&]start=)[^&]*/, `$1${start}`)}${hash}`;
  }
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}start=${start}${hash}`;
}

/** A stream request on the backend's own stream route (where `start=` means a server-side start). */
const NEUTRAL_STREAM = /\/api\/v1\/stream\/[a-z][a-z0-9-]*:/;
const AUDIO_TYPES = new Set(['audio', 'track', 'audiobook', 'podcast']);

/**
 * The media info with its stream minted at an explicit start (a hand-off's
 * position, a play's `seconds`): the server adds `start=` only for its own
 * resume, so without this a stream asked to begin at 978 s is transcoded from
 * 0 and the player's seek lands past the transcoder's head (a stall, then a
 * hard reset). Video on the stream route only: an audio stream is the file
 * itself and the player seeks in it. Returns `info` itself when nothing applies.
 */
export function withExplicitStart(info, startSec) {
  const url = info?.mediaUrl;
  if (typeof url !== 'string' || !NEUTRAL_STREAM.test(url)) return info;
  if (!Number.isFinite(startSec) || startSec <= 0) return info;
  if (AUDIO_TYPES.has(String(info.mediaType || '').toLowerCase())) return info;
  return { ...info, mediaUrl: withStartParam(url, startSec) };
}
