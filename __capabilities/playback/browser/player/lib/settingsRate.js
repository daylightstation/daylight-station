// The speed a screen plays a Plex item at when nothing asked for one: the
// playback settings layer (GET /api/v1/playback-settings), resolved for the
// item's collection and the person this screen plays for (the device's owner
// in devices.yml; a screen with no owner gets the class default). See
// __docs/reference/player/playback-quality.md, "Playback context".

// The settings layer's range (server domain/settings/vocabulary.mjs RATE_MIN/RATE_MAX).
const MIN_RATE = 0.5;
const MAX_RATE = 3;

/**
 * The settings request for an item, or null when the settings layer is not
 * asked: a live item (no speed), or not Plex. (Whether a rate was already given
 * is the Player's call: see Player.jsx.)
 * @param {{contentId?: string|null, isLive?: boolean}} item
 * @returns {string|null}
 */
export function settingsRateRequest({ contentId = null, isLive = false } = {}) {
  if (typeof contentId !== 'string' || !contentId.startsWith('plex:')) return null;
  if (isLive === true) return null;
  return `api/v1/playback-settings?${new URLSearchParams({ contentId })}`;
}

/**
 * The resolved speed of a settings answer, or null.
 * @param {{settings?: {playbackRate?: {value?: unknown}}}|null} answer
 * @returns {number|null}
 */
export function settingsRateOf(answer) {
  const value = answer?.settings?.playbackRate?.value;
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_RATE && value <= MAX_RATE ? value : null;
}
