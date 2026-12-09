import { pagePiano } from './bridgeMidiOut.js';

/**
 * The piano doctor, in the Daylight app on the tablet. It checks each layer between
 * the piano and this page and fixes only the one that failed. The page asks it to
 * check or fix and reads its verdict; everything else happens natively.
 */

/** The doctor's latest verdict, advice and fix in progress, or null off the tablet. */
export function doctorSummary() {
  try { return pagePiano()?.doctor?.() ?? null; } catch { return null; }
}

/** Log a maintenance-panel event with the incident it happened in: opened, closed or action. */
export function markMaintenance(event, detail = {}) {
  try { return pagePiano()?.maintenance?.(event, detail) === true; } catch { return false; }
}

const FAILED_TEXT = 'The piano link did not come back.';

function fixResult(last) {
  if (last.fixed === true) return { ok: true, reason: 'fixed', recoveredAt: last.rung ?? null, verdict: last.verdict ?? null };
  if (last.advice) return { ok: false, reason: 'needs-a-person', verdict: last.advice };
  return { ok: false, reason: last.reason || 'not-fixed', verdict: FAILED_TEXT };
}

/** Ask the doctor to fix the failed layer, and wait for its answer. */
export async function resetPianoBridge({ timeoutMs = 240000, pollMs = 500 } = {}) {
  const piano = pagePiano();
  if (!piano?.fixDoctor) return { ok: false, reason: 'unavailable' };
  const before = piano.doctor()?.lastFix?.seq ?? 0;
  if (!piano.fixDoctor()) return { ok: false, reason: 'busy' };
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, Math.max(0, deadline - Date.now()))));
    const summary = piano.doctor();
    if (summary && !summary.fixing && summary.lastFix && summary.lastFix.seq !== before) return fixResult(summary.lastFix);
  }
  return { ok: false, reason: 'timeout' };
}

export default resetPianoBridge;
