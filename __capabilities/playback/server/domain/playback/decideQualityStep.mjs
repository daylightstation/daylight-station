/**
 * decideQualityStep — one automatic quality step for one play.
 *
 * Plan 2 (playback context, quality), Phase C. The phone gathers the evidence
 * (stalls, buffer-ahead samples, the rate it plays at) and asks home; this is
 * the rule home answers with. The web player runs the same shared ladder
 * (qualityLadder.mjs) in the browser, so the deficit, the drain and the step up
 * mean the same on both.
 *
 * A step is for this play only: never a remembered setting, never a choice
 * posted to the settings layer. Bounds, so it cannot oscillate:
 * - `autoAdjust`: 'off' holds; 'down' only steps down; 'both' also steps back
 *   up toward the resolved quality after a stable period.
 * - The automatic floor is the policy floor (480). A resolved quality below it
 *   (a person chose 360) is the floor instead. Never to audio: audio is a
 *   person's choice.
 * - The per-play step cap and the dwell after each step (policy).
 *
 * Pure, clock injected. Quality ids are the ladder's (playbackQuality.mjs).
 */

import { QUALITY_RUNGS, qualityIdOf, AUDIO_QUALITY } from '#shared/contracts/media/playbackQuality.mjs';
import { decideDeliveryDeficit, decideBufferDrain, nextRungUp } from '#shared/contracts/media/qualityLadder.mjs';

export const AUTO_ADJUST_MODES = Object.freeze(['off', 'down', 'both']);
const DEFAULT_MODE = 'down';

/** High to low. */
const RUNG_IDS = QUALITY_RUNGS.map((rung) => rung.id);
const rungIndex = (id) => RUNG_IDS.indexOf(id);

/**
 * @param {object} p
 * @param {'off'|'down'|'both'} p.autoAdjust      the settings layer's answer; anything else is 'down'
 * @param {string} p.resolved                     the settings layer's quality for this item ('720', 'auto')
 * @param {string} p.current                      the rung playing ('480'; 'audio'; 'auto' is unknown)
 * @param {string[]} p.options                    announced quality ids for this item
 * @param {object} p.evidence
 * @param {{atMs:number, bufferAheadSec:number|null, growthRate:number|null, durationMs?:number|null}[]} [p.evidence.stalls]
 * @param {{atMs:number, bufferAheadSec:number, playing:boolean}[]} [p.evidence.samples]
 * @param {{atMs:number, source:string}[]} [p.evidence.seeks]
 * @param {number} [p.evidence.playbackRate]
 * @param {number|null} [p.evidence.stableSinceMs]  no stalls and buffer above high water since
 * @param {{atMs:number}[]} p.steps               automatic steps taken this play
 * @param {number} p.now
 * @param {object} p.policy                       normalizeQualityLadder() result
 * @returns {{action:'step', to:string, direction:'down'|'up', reason:string}
 *   | {action:'hold', reason:string, retryInMs?:number}}
 */
export function decideQualityStep({ autoAdjust, resolved, current, options = [], evidence = {}, steps = [], now, policy }) {
  const mode = AUTO_ADJUST_MODES.includes(autoAdjust) ? autoAdjust : DEFAULT_MODE;
  if (mode === 'off') return { action: 'hold', reason: 'auto-adjust-off' };
  if (current === AUDIO_QUALITY) return { action: 'hold', reason: 'audio' };
  const playing = qualityIdOf(current);
  if (!playing || rungIndex(playing) < 0) return { action: 'hold', reason: 'unknown-rung' };
  if (steps.length >= policy.maxSteps) return { action: 'hold', reason: 'step-cap' };
  const last = steps[steps.length - 1];
  if (last && now - last.atMs < policy.dwellMs) return { action: 'hold', reason: 'dwell', retryInMs: policy.dwellMs - (now - last.atMs) };

  const playbackRate = evidence.playbackRate;
  const deficit = decideDeliveryDeficit({
    stalls: evidence.stalls ?? [], seeks: evidence.seeks ?? [], now, sinceMs: last?.atMs ?? -Infinity, policy, playbackRate,
  });
  const drain = deficit.deficit ? null
    : decideBufferDrain({ samples: (evidence.samples ?? []).filter((s) => !last || s.atMs > last.atMs), playbackRate, now, policy });
  const behind = deficit.deficit ? deficit : (drain.deficit ? drain : null);

  if (behind) {
    const resolvedRung = qualityIdOf(resolved);
    const floorIndex = Math.max(rungIndex(policy.floor), resolvedRung && rungIndex(resolvedRung) >= 0 ? rungIndex(resolvedRung) : -1);
    const announced = RUNG_IDS.filter((id) => options.includes(id));
    const lower = announced.find((id) => rungIndex(id) > rungIndex(playing));
    if (!lower || rungIndex(lower) > floorIndex) return { action: 'hold', reason: 'at-floor' };
    return { action: 'step', to: lower, direction: 'down', reason: behind.reason };
  }

  if (mode === 'both') {
    const up = nextRungUp({
      current: playing, resolved, options, steps, stableSinceMs: evidence.stableSinceMs ?? null, now, policy,
    });
    if (up.action === 'step') return { action: 'step', to: up.to, direction: 'up', reason: up.reason };
    return up.retryInMs != null ? { action: 'hold', reason: up.reason, retryInMs: up.retryInMs } : { action: 'hold', reason: up.reason };
  }
  return { action: 'hold', reason: deficit.reason };
}
