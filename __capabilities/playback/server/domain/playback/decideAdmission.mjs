/**
 * Capacity admission: the rung a new video encode starts at when the encoder
 * host is already busy.
 *
 * 2026-11-27: a 1080p HEVC Main 10 film was admitted as the third concurrent
 * Plex encode on a host at load ~33 on 16 cores, and starved from its first
 * minute. Nothing looked at either number before starting it. The household
 * decided (2026-11-28): host load may be used, but only as a hint for the rung
 * a play starts at, never as a reason to step down mid-play; and an encode
 * that would be one too many starts a rung lower, never refused.
 *
 * Pure. Rungs are the quality ladder's own table (resolution rungs only, the
 * floor respected), in the provider-neutral vocabulary (`maxResolution`,
 * `maxVideoBitrate`). The result is a ceiling that travels exactly like risk
 * memory's start rung (and like explicit quality): the client's ladder then
 * steps on from it if the play still starves.
 *
 * Reference: __docs/reference/player/playback-quality.md (Capacity admission).
 */

import { hasExplicitQuality, normalizeRung } from './decideStartRung.mjs';

export const DEFAULT_ADMISSION = Object.freeze({
  // Off until the household turns it on (adaptive_quality.admission.enabled: true).
  enabled: false,
  // Encodes already running at which a new one starts a rung lower
  // (three running: the fourth starts lower).
  busyEncodes: 3,
  // One-minute host load per core at which a new encode starts a rung lower.
  busyLoadPerCore: 1.5,
});

const posInt = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const posNum = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const pick = (obj, camel, snake) => (obj?.[camel] !== undefined ? obj[camel] : obj?.[snake]);

/** `adaptive_quality.admission` from player config; malformed fields keep defaults. */
export function normalizeAdmission(raw) {
  const d = DEFAULT_ADMISSION;
  if (!raw || typeof raw !== 'object') return d;
  return Object.freeze({
    enabled: raw.enabled === true ? true : raw.enabled === false ? false : d.enabled,
    busyEncodes: posInt(pick(raw, 'busyEncodes', 'busy_encodes')) ?? d.busyEncodes,
    busyLoadPerCore: posNum(pick(raw, 'busyLoadPerCore', 'busy_load_per_core')) ?? d.busyLoadPerCore,
  });
}

/**
 * Should the encoder's load be read for this play at all? Cheap, and checked
 * before any read so a play that cannot be lowered never waits on one.
 * @returns {{applies: boolean, reason: string|null}}
 */
export function admissionApplies({ policy, admission = DEFAULT_ADMISSION, quality = {}, expectedConversion = null }) {
  if (!policy?.enabled) return { applies: false, reason: 'disabled' };
  if (!admission?.enabled) return { applies: false, reason: 'admission-off' };
  if (hasExplicitQuality(quality)) return { applies: false, reason: 'explicit-quality' };
  if (expectedConversion !== 'video') return { applies: false, reason: 'no-video-encode' };
  return { applies: true, reason: null };
}

/**
 * @param {object} p
 * @param {object} p.policy                 normalizeQualityLadder() result
 * @param {object} [p.admission]            normalizeAdmission() result
 * @param {object} [p.quality]              the request's quality intent
 * @param {string|null} p.expectedConversion  from the provider's description, request quality only
 * @param {{maxResolution:string, maxVideoBitrate:number}|null} [p.startCeiling]  risk memory's start rung, if any
 * @param {{activeEncodes:number|null, loadPerCore:number|null}} p.load  null fields are unknown
 * @returns {{ceiling: {maxResolution:string, maxVideoBitrate:number}|null, reason: string, busy: string[]}}
 */
export function decideAdmission({ policy, admission = DEFAULT_ADMISSION, quality = {}, expectedConversion = null, startCeiling = null, load = {} }) {
  const gate = admissionApplies({ policy, admission, quality, expectedConversion });
  if (!gate.applies) return { ceiling: null, reason: gate.reason, busy: [] };

  const activeEncodes = Number.isFinite(load?.activeEncodes) ? load.activeEncodes : null;
  const loadPerCore = Number.isFinite(load?.loadPerCore) ? load.loadPerCore : null;
  const busy = [];
  if (activeEncodes != null && activeEncodes >= admission.busyEncodes) busy.push('encodes');
  if (loadPerCore != null && loadPerCore >= admission.busyLoadPerCore) busy.push('host-load');
  if (!busy.length) {
    return { ceiling: null, reason: activeEncodes == null && loadPerCore == null ? 'load-unknown' : 'capacity-ok', busy };
  }

  // Resolution rungs only (a `when: link` rung is for a slow link mid-play),
  // already cut at the floor by normalizeQualityLadder.
  const rungs = policy.rungs.filter((r) => r.when !== 'link');
  const base = normalizeRung(startCeiling) ?? rungs[0];
  const height = Number(base.maxResolution);
  let index = rungs.findIndex((r) => Number(r.maxResolution) <= height);
  if (index === -1) index = rungs.length - 1;
  // One rung per busy signal: a host that is both over its encode count and
  // loaded starts two lower. Never below the floor; never refused.
  const target = Math.min(index + busy.length, rungs.length - 1);
  if (target === index) return { ceiling: null, reason: 'at-floor', busy };
  const rung = rungs[target];
  return {
    ceiling: { maxResolution: rung.maxResolution, maxVideoBitrate: Math.min(rung.maxVideoBitrate, base.maxVideoBitrate) },
    reason: 'busy',
    busy,
  };
}
