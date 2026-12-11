/** Provider-neutral video quality intent. Bitrate is kbps; resolution is a class. */
export const PLAYBACK_QUALITY_KEYS = Object.freeze(['maxResolution', 'maxVideoBitrate', 'transcode', 'adaptive']);

export const AUTO_QUALITY = 'auto';
export const AUDIO_QUALITY = 'audio';

/**
 * The one quality ladder, high to low. Every other table (settings vocabulary,
 * step-down rungs, risk memory, provider dimensions) reads this one.
 * maxVideoBitrate is kbps; null means the rung is never transcoded to (only a
 * source that already is that size plays it).
 */
export const QUALITY_RUNGS = Object.freeze([
  Object.freeze({ id: '2160', width: 3840, height: 2160, maxVideoBitrate: null }),
  Object.freeze({ id: '1440', width: 2560, height: 1440, maxVideoBitrate: null }),
  Object.freeze({ id: '1080', width: 1920, height: 1080, maxVideoBitrate: 8000 }),
  Object.freeze({ id: '720', width: 1280, height: 720, maxVideoBitrate: 4000 }),
  Object.freeze({ id: '480', width: 854, height: 480, maxVideoBitrate: 2000 }),
  Object.freeze({ id: '360', width: 640, height: 360, maxVideoBitrate: 750 }),
  Object.freeze({ id: '240', width: 426, height: 240, maxVideoBitrate: 320 }),
]);

export const QUALITY_IDS = Object.freeze([...QUALITY_RUNGS.map((rung) => rung.id), AUDIO_QUALITY]);
const RUNG_BY_ID = new Map(QUALITY_RUNGS.map((rung) => [rung.id, rung]));
const RESOLUTIONS = new Set(RUNG_BY_ID.keys());

/** The table's rung for an id, or null. */
export function qualityRung(id) {
  return RUNG_BY_ID.get(String(id)) ?? null;
}

/** '480p' | 480 -> '480'; 'auto'; 'audio'; anything else -> null. */
export function qualityIdOf(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim().toLowerCase();
  if (text === AUTO_QUALITY || text === AUDIO_QUALITY) return text;
  const id = text.replace(/p$/, '');
  return RUNG_BY_ID.has(id) ? id : null;
}

/** The caps a source applies for a quality id. */
export function capsForQuality(id) {
  if (id === AUDIO_QUALITY) return { audioOnly: true };
  const rung = RUNG_BY_ID.get(String(id));
  if (!rung) return {};
  return rung.maxVideoBitrate == null
    ? { maxResolution: rung.id }
    : { maxResolution: rung.id, maxVideoBitrate: rung.maxVideoBitrate };
}

/** The smallest rung whose box holds the frame (8 px slack for codec padding). */
export function rungOfFrame(width, height) {
  const long = Math.max(Number(width) || 0, Number(height) || 0);
  const short = Math.min(Number(width) || 0, Number(height) || 0);
  if (long <= 0 || short <= 0) return null;
  for (let i = QUALITY_RUNGS.length - 1; i >= 0; i -= 1) {
    const rung = QUALITY_RUNGS[i];
    if (long <= rung.width + 8 && short <= rung.height + 8) return rung.id;
  }
  return QUALITY_RUNGS[0].id;
}

function invalid(field, expected) {
  const error = new TypeError(`${field}: ${expected}`);
  error.status = 400;
  error.code = 'VALIDATION';
  throw error;
}

function resolution(value) {
  if (typeof value !== 'string' && typeof value !== 'number') invalid('maxResolution', 'expected a resolution class');
  const normalized = String(value).replace(/p$/, '');
  if (!RESOLUTIONS.has(normalized)) invalid('maxResolution', `expected ${[...RESOLUTIONS].reverse().join(', ')}`);
  return normalized;
}

/** Normalize only quality fields; omission preserves the existing playback policy. */
export function normalizePlaybackQuality(input = {}) {
  const result = {};
  if (input.quality != null) {
    const id = qualityIdOf(input.quality);
    if (id == null) invalid('quality', `expected auto or one of ${QUALITY_IDS.join(', ')}`);
    result.quality = id;
  }
  if (input.maxResolution != null) result.maxResolution = resolution(input.maxResolution);
  if (input.maxVideoResolution != null) {
    const alias = resolution(input.maxVideoResolution);
    if (result.maxResolution != null && result.maxResolution !== alias) invalid('maxResolution', 'conflicts with maxVideoResolution');
    result.maxResolution = alias;
  }
  if (input.maxVideoBitrate != null) {
    const value = input.maxVideoBitrate;
    if ((typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)))
      || !Number.isSafeInteger(Number(value)) || Number(value) <= 0) invalid('maxVideoBitrate', 'expected a positive integer in kbps');
    result.maxVideoBitrate = Number(value);
  }
  if (input.transcode != null) {
    if (!['auto', 'force'].includes(input.transcode)) invalid('transcode', 'expected auto or force');
    result.transcode = input.transcode;
  }
  if (input.adaptive != null) {
    if (![true, false, 'true', 'false'].includes(input.adaptive)) invalid('adaptive', 'expected true or false');
    result.adaptive = input.adaptive === true || input.adaptive === 'true';
  }
  return result;
}

/** Replace an item's overrides, including clearing previously selected caps. */
export function withPlaybackQuality(item, quality = {}) {
  const next = { ...item };
  for (const key of [...PLAYBACK_QUALITY_KEYS, 'maxVideoResolution', 'quality']) delete next[key];
  const normalized = normalizePlaybackQuality(quality);
  // An explicit replacement (including {}) is authoritative over launch defaults.
  return { ...next, ...normalized, qualityOverrides: normalized };
}

/** A command always names the visit it is intended to change. */
export function normalizePlaybackQualityChange(input = {}) {
  if (typeof input.contentId !== 'string' || !input.contentId) invalid('contentId', 'required for a quality change');
  if (!input.quality || typeof input.quality !== 'object' || Array.isArray(input.quality)) invalid('quality', 'expected an overrides object');
  const result = { contentId: input.contentId, quality: normalizePlaybackQuality(input.quality) };
  for (const key of ['queueItemId', 'sessionId']) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== 'string' || !input[key]) invalid(key, 'expected a non-empty string');
    result[key] = input[key];
  }
  return result;
}

/**
 * May a person change this item's quality? An item that announces its options (play and
 * queue answers, spec S5) can when it offers more than one. List rows and containers carry
 * no announcement yet; for them the source that implements quality intent still decides,
 * and a container passes it to its video children.
 */
export function supportsPlaybackQuality(item) {
  if (Array.isArray(item?.qualityOptions)) return item.qualityOptions.length > 1;
  const id = item?.contentId ?? item?.id ?? '';
  const kinds = [item?.type, item?.metadata?.type, item?.mediaType, item?.format];
  return /^plex(?:-[^:]+)?:/.test(id) && !kinds.some(kind =>
    ['audio', 'track', 'song', 'album', 'artist', 'image', 'photo', 'readalong', 'singalong'].includes(kind));
}

/** Snapshot mutation for a quality change on one current visit, never a new Play. */
export function playbackQualityChange(snapshot, { contentId, queueItemId, sessionId, quality } = {}) {
  if (!snapshot?.currentItem) return { ok: false, code: 'NO_PLAYBACK' };
  const entry = snapshot.queue?.items?.[snapshot.queue?.currentIndex];
  if (contentId !== snapshot.currentItem.contentId
    || (queueItemId != null && queueItemId !== entry?.queueItemId)
    || (sessionId != null && sessionId !== snapshot.sessionId)) return { ok: false, code: 'PLAYBACK_CHANGED' };
  if (!quality || typeof quality !== 'object' || Array.isArray(quality)) invalid('quality', 'expected an overrides object');
  if (!supportsPlaybackQuality(snapshot.currentItem)) return { ok: false, code: 'QUALITY_UNSUPPORTED' };
  const normalized = normalizePlaybackQuality(quality);
  return { ok: true, snapshot: {
    ...snapshot,
    currentItem: withPlaybackQuality(snapshot.currentItem, normalized),
    queue: { ...snapshot.queue, items: (snapshot.queue?.items ?? []).map((item, index) =>
      index === snapshot.queue.currentIndex ? withPlaybackQuality(item, normalized) : item) },
  } };
}
