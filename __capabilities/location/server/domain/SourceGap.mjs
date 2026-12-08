/**
 * SourceGap: whether a user's location source has stopped reporting.
 *
 * Pure domain service; the caller passes the current time. The rule exists
 * because a phone that is at home and still sends nothing, while a phone whose
 * tracking app was killed also sends nothing. A second, independent witness
 * (another tracker on the same phone) tells the two apart: if the witness saw
 * the phone move well after the last point, the source is the one at fault.
 *
 *   - Witness moved after `lastAt + 30 min`, and the last point is over 3 h old: gap.
 *   - Over 24 h without a point (or none in the lookback): gap, witness or not.
 *   - No witness configured and the source sends heartbeats: over 3 h is a gap.
 *
 * @module location/domain/SourceGap
 */

const HOUR_MS = 60 * 60 * 1000;

export const SOURCE_GAP_RULES = Object.freeze({
  witnessGapMs: 3 * HOUR_MS,
  witnessSlackMs: 30 * 60 * 1000,
  silenceMs: 24 * HOUR_MS,
  heartbeatGapMs: 3 * HOUR_MS,
});

/**
 * @typedef {{kind: 'moved', movedAt: string|null} | {kind: 'none'} | {kind: 'unknown'}} WitnessReading
 *   `moved`: a witness is configured and was read (movedAt null when it has not moved yet);
 *   `none`: no witness is configured for the user; `unknown`: the witness could not be read.
 */

/**
 * @param {Object} input
 * @param {number} input.nowMs
 * @param {string|null} input.lastAt - newest point in the lookback, ISO, or null
 * @param {WitnessReading} input.witness
 * @param {boolean} [input.heartbeatExpected] - the source reports at least hourly while still
 * @param {Object} [input.rules]
 * @returns {{gap: boolean, reason: 'witness_moved'|'silence'|'heartbeat_missed'|null}}
 */
export function evaluateSourceGap({ nowMs, lastAt, witness, heartbeatExpected = false, rules = SOURCE_GAP_RULES }) {
  const lastMs = lastAt ? Date.parse(lastAt) : NaN;
  if (!Number.isFinite(lastMs)) return { gap: true, reason: 'silence' };
  const age = nowMs - lastMs;
  if (age > rules.silenceMs) return { gap: true, reason: 'silence' };

  if (witness?.kind === 'moved') {
    const movedMs = witness.movedAt ? Date.parse(witness.movedAt) : NaN;
    if (age > rules.witnessGapMs && Number.isFinite(movedMs) && movedMs > lastMs + rules.witnessSlackMs) {
      return { gap: true, reason: 'witness_moved' };
    }
    return { gap: false, reason: null };
  }
  if (witness?.kind === 'none' && heartbeatExpected && age > rules.heartbeatGapMs) {
    return { gap: true, reason: 'heartbeat_missed' };
  }
  return { gap: false, reason: null };
}
