/**
 * The pure half of the waveform's data: decoding a peaks JSON (v1: one byte per 1/rate s, the loudest
 * sample of the bin, square-rooted) and laying segments out as columns. Shared by every admin tool
 * that draws a waveform; where the segments come from is the PeaksContext's business.
 */

const unb64 = (s) => { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

/** The peaks JSON as a segment, or null when it is not version 1 or malformed. */
export function decodePeaks(json) {
  if (!json || json.v !== 1 || typeof json.peaks !== 'string') return null;
  const { start, end, rate } = json;
  if (![start, end, rate].every(Number.isFinite) || rate <= 0) return null;
  try { return { start, end, rate, peaks: unb64(json.peaks) }; } catch { return null; }
}

/** Where a segment's data ends. */
export const segmentEnd = (s) => s.start + s.peaks.length / s.rate;
export const overlaps = (s, from, to) => s.start < to && segmentEnd(s) > from;

/**
 * Per column of the window, the largest peak ÷ 255 within the column's slice of time, or -1 where
 * no segment has data.
 */
export function waveColumns(segments, from, to, columns) {
  const out = new Float32Array(columns).fill(-1);
  const step = (to - from) / columns;
  for (const s of segments) {
    if (!overlaps(s, from, to)) continue;
    const c0 = Math.max(0, Math.floor((s.start - from) / step));
    const c1 = Math.min(columns - 1, Math.ceil((segmentEnd(s) - from) / step));
    for (let c = c0; c <= c1; c++) {
      const t0 = from + c * step;
      const lo = Math.max(0, Math.floor((t0 - s.start) * s.rate + 1e-6));
      const hi = Math.min(s.peaks.length, Math.max(lo + 1, Math.ceil((t0 + step - s.start) * s.rate - 1e-6)));
      if (hi <= lo) continue;
      let max = 0;
      for (let i = lo; i < hi; i++) if (s.peaks[i] > max) max = s.peaks[i];
      const v = max / 255;
      if (v > out[c]) out[c] = v;
    }
  }
  return out;
}
