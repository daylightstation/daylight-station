/**
 * Home decides one automatic quality step for a player that cannot run the
 * shared ladder itself (the phone; plan 2 Phase C). The player sends the
 * evidence it measured (stalls, buffer-ahead samples, seeks, the rate it plays
 * at) on its own clock; the rule is decideQualityStep, with the household's
 * adaptive_quality policy and the qualities the item announces.
 *
 * A step is for this play only: nothing is remembered, no preference is read
 * or written (the options are resolved with no person).
 */
import { decideQualityStep, AUTO_ADJUST_MODES } from '../../domain/playback/decideQualityStep.mjs';
import { normalizeQualityLadder } from '#shared/contracts/media/qualityLadder.mjs';
import { qualityIdOf } from '#shared/contracts/media/playbackQuality.mjs';
import { ValidationError } from '#domains/core/errors/index.mjs';

const NO_LOG = Object.freeze({ debug() {}, info() {}, warn() {}, error() {} });
/** Evidence lists are the player's last minute; anything longer is cut to the newest. */
const MAX_ENTRIES = 120;

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const isMap = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

function listOf(value, field, entry) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${field} must be a list`, { field, value });
  return value.slice(-MAX_ENTRIES).map((x) => entry(isMap(x) ? x : {})).filter((x) => x != null);
}

function evidenceOf(raw) {
  if (!isMap(raw)) throw new ValidationError('evidence is required', { field: 'evidence', value: raw });
  if (!finite(raw.atMs)) throw new ValidationError('evidence.atMs must be a number', { field: 'evidence.atMs', value: raw.atMs });
  return {
    atMs: raw.atMs,
    playbackRate: finite(raw.playbackRate) && raw.playbackRate > 0 ? raw.playbackRate : 1,
    stableSinceMs: finite(raw.stableSinceMs) ? raw.stableSinceMs : null,
    stalls: listOf(raw.stalls, 'evidence.stalls', (s) => (finite(s.atMs) ? {
      atMs: s.atMs,
      bufferAheadSec: finite(s.bufferAheadSec) ? s.bufferAheadSec : null,
      growthRate: finite(s.growthRate) ? s.growthRate : null,
      durationMs: finite(s.durationMs) && s.durationMs >= 0 ? s.durationMs : null,
    } : null)),
    samples: listOf(raw.samples, 'evidence.samples', (s) => (finite(s.atMs) && finite(s.bufferAheadSec)
      ? { atMs: s.atMs, bufferAheadSec: s.bufferAheadSec, playing: s.playing === true } : null)),
    seeks: listOf(raw.seeks, 'evidence.seeks', (s) => (finite(s.atMs) ? { atMs: s.atMs, source: typeof s.source === 'string' ? s.source : 'user' } : null)),
  };
}

export class DecideQualityStep {
  #resolver; #readLadder; #logger;

  /**
   * @param {object} deps
   * @param {{execute: Function}} deps.settingsResolver - ResolvePlaybackSettings: the item's announced options
   * @param {() => object} deps.readLadderConfig - the household's raw adaptive_quality block
   * @param {object} [deps.logger]
   */
  constructor({ settingsResolver, readLadderConfig, logger = NO_LOG }) {
    if (!settingsResolver || typeof readLadderConfig !== 'function') {
      throw new Error('DecideQualityStep requires settingsResolver and readLadderConfig');
    }
    this.#resolver = settingsResolver;
    this.#readLadder = readLadderConfig;
    this.#logger = logger;
  }

  /**
   * @returns {Promise<{action:'step', to:string, direction:'down'|'up', reason:string}|{action:'hold', reason:string, retryInMs?:number}>}
   */
  async execute({ contentId, autoAdjust = null, resolved = null, current, evidence, steps = [], deviceId = null }) {
    if (typeof contentId !== 'string' || !contentId) throw new ValidationError('contentId is required', { field: 'contentId', value: contentId });
    const mode = autoAdjust == null ? 'down' : autoAdjust;
    if (!AUTO_ADJUST_MODES.includes(mode)) throw new ValidationError('autoAdjust must be off, down or both', { field: 'autoAdjust', value: autoAdjust });
    const playing = qualityIdOf(current);
    if (!playing) throw new ValidationError('current must be a quality id', { field: 'current', value: current });
    const want = resolved == null ? 'auto' : qualityIdOf(resolved);
    if (!want) throw new ValidationError('resolved must be a quality id', { field: 'resolved', value: resolved });
    const ev = evidenceOf(evidence);
    const taken = listOf(steps, 'steps', (s) => (finite(s.atMs) ? { atMs: s.atMs } : null));

    // No person: the options come from the catalog and nothing remembered is read.
    const answer = await this.#resolver.execute({ contentId });
    const options = Array.isArray(answer?.options) ? answer.options.map((o) => o.id) : [];
    const policy = normalizeQualityLadder(this.#readLadder() ?? null);
    const decision = decideQualityStep({
      autoAdjust: mode, resolved: want, current: playing, options, evidence: ev, steps: taken, now: ev.atMs, policy,
    });

    if (decision.action === 'step' && decision.direction === 'down') {
      this.#logger.info?.('playback.delivery.deficit', {
        contentId, deviceId, reason: decision.reason, stalls: ev.stalls.length, samples: ev.samples.length,
        playbackRate: ev.playbackRate, lastStall: ev.stalls[ev.stalls.length - 1] ?? null,
      });
    }
    if (decision.action === 'step') {
      this.#logger.info?.('playback.quality.step', {
        contentId, deviceId, from: playing, to: decision.to, direction: decision.direction, reason: decision.reason,
        autoAdjust: mode, steps: taken.length,
      });
    } else {
      this.#logger.debug?.('playback.quality.hold', { contentId, deviceId, current: playing, reason: decision.reason });
    }
    return decision;
  }
}

export default DecideQualityStep;
