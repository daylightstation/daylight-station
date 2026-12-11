/**
 * The playback settings vocabulary (spec: "Playback context layer").
 * Settings follow what a person is doing with the media: a content class, an intent and a
 * collection. These are the values every layer above speaks; provider words stay in adapters.
 */
import { ValidationError } from '#domains/core/errors/index.mjs';

export const CONTENT_CLASS = Object.freeze({
  spoken: 'spoken', screen: 'screen', homeVideo: 'home-video', music: 'music',
});
/** High to low. `audio` is below every picture. `auto` is not a rung: it means "best announced". */
export const QUALITY_LADDER_IDS = Object.freeze(['2160', '1440', '1080', '720', '480', '360', '240', 'audio']);
export const AUTO_ADJUST = Object.freeze({ off: 'off', down: 'down', both: 'both' });
export const DEFAULT_INTENT = 'default';
export const RATE_MIN = 0.5;
export const RATE_MAX = 3;

const CLASSES = new Set(Object.values(CONTENT_CLASS));
const MODES = new Set(Object.values(AUTO_ADJUST));
const INTENT = /^[a-z][a-z0-9-]{0,31}$/;

export function contentClassOf(value) {
  return CLASSES.has(value) ? value : null;
}

export function playbackRateOf(value) {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(n) || n < RATE_MIN || n > RATE_MAX) {
    throw new ValidationError('playbackRate must be between 0.5 and 3', { field: 'playbackRate', value });
  }
  return Math.round(n * 20) / 20;
}

export function qualityOf(value) {
  const id = String(value ?? '').trim().replace(/p$/, '');
  if (id === 'auto' || QUALITY_LADDER_IDS.includes(id)) return id;
  throw new ValidationError('quality must be auto, audio or a ladder resolution', { field: 'quality', value });
}

export function autoAdjustOf(value) {
  if (MODES.has(value)) return value;
  throw new ValidationError('autoAdjust must be off, down or both', { field: 'autoAdjust', value });
}

export function intentIdOf(value) {
  if (value == null || value === '') return DEFAULT_INTENT;
  if (typeof value === 'string' && INTENT.test(value)) return value;
  throw new ValidationError('intent must be a kebab-case id', { field: 'intent', value });
}
