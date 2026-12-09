/**
 * The span a provider activity covers, as `{ startMs, endMs }`, or null.
 *
 * Strava shape: `start_date` (ISO, UTC) plus `elapsed_time` (seconds, wall
 * clock including pauses). Used to describe only what happened during one
 * person's activity, not the whole household session it matched.
 */
export function activityWindowOf(activity) {
  const startMs = Date.parse(activity?.start_date ?? '');
  const elapsed = Number(activity?.elapsed_time);
  if (!Number.isFinite(startMs) || !Number.isFinite(elapsed) || elapsed <= 0) return null;
  return { startMs, endMs: startMs + elapsed * 1000 };
}

export default activityWindowOf;
