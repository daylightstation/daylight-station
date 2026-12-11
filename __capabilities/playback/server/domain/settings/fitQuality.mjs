/**
 * A quality choice is a ceiling fitted to what the item offers (spec S5 "Applying a choice").
 * Pure. `options` are the ids the item announced (e.g. ['auto','720','480','360','240','audio']);
 * null means nothing is known about the item, and the value passes unchanged.
 */
import { QUALITY_LADDER_IDS } from './vocabulary.mjs';

const AUTO = 'auto';
const AUDIO = 'audio';
const rank = (id) => QUALITY_LADDER_IDS.indexOf(id);
const isRung = (id) => id !== AUDIO && rank(id) !== -1;

function announcedRungs(options) {
  return [...new Set((options ?? []).filter(isRung))].sort((a, b) => rank(a) - rank(b));
}

/** The highest rung the item announced, or 'auto' when it announced none. */
export function bestOf(options) {
  return announcedRungs(options)[0] ?? AUTO;
}

function fitted(value, asked) {
  return { value, fitted: value !== asked };
}

/** @returns {{ value: string, fitted: boolean }} */
export function fitQuality(value, options) {
  if (!Array.isArray(options) || value === AUTO) return { value, fitted: false };
  if (value === AUDIO) {
    return options.includes(AUDIO) ? { value, fitted: false } : fitted(AUTO, value);
  }
  if (!isRung(value)) return { value, fitted: false };
  const rungs = announcedRungs(options);
  if (!rungs.length) return fitted(AUTO, value);
  // The nearest announced rung at or below the choice; the lowest when none is.
  const atOrBelow = rungs.find((id) => rank(id) >= rank(value)) ?? rungs[rungs.length - 1];
  // At the source's best, the item plays as it is: never transcode a 480p source to 480p.
  return fitted(atOrBelow === rungs[0] ? AUTO : atOrBelow, value);
}
