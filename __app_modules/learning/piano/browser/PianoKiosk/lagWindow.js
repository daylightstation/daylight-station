// lagWindow.js — every input note's delivery lag, summarised once a minute.
//
// The previous log kept 6 sampled notes a minute, which hid the tail: a 755 ms p99
// was visible only after 30 days of samples. This counts every note and reports
// percentiles per window, so one bad minute shows on its own.

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

/**
 * @param {{windowMs?: number, cap?: number}} [opts]
 * @returns {{record: (lagMs: number, nowMs: number) => object|null}}
 *   record() answers the finished window's summary when this note starts a new one.
 */
export function createLagWindow({ windowMs = 60_000, cap = 4096 } = {}) {
  let start = null;
  let lags = [];
  let total = 0;

  const summary = () => {
    const sorted = [...lags].sort((a, b) => a - b);
    return {
      n: total,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: sorted[sorted.length - 1],
      over250: sorted.filter((v) => v > 250).length,
      windowMs,
    };
  };

  return {
    record(lagMs, nowMs) {
      let done = null;
      if (start !== null && nowMs - start >= windowMs) {
        if (total > 0) done = summary();
        start = null;
      }
      if (start === null) { start = nowMs; lags = []; total = 0; }
      total += 1;
      // Past the cap the window still counts notes; the percentiles are over the first `cap`.
      if (lags.length < cap) lags.push(Math.max(0, Math.round(lagMs)));
      return done;
    },
  };
}

export default createLagWindow;
