/** The device and network ceiling: it lowers quality, never raises it (spec: "ceiling"). */
import { QUALITY_LADDER_IDS, qualityOf } from './vocabulary.mjs';

const rank = (id) => QUALITY_LADDER_IDS.indexOf(id);
const idOf = (value) => { try { return qualityOf(value); } catch { return null; } };

/**
 * Both sides are normalized ('480p' and 480 read as '480'). A quality or ceiling that is not
 * a known rung (or a ceiling of 'auto') cannot be compared, so the quality passes unchanged.
 */
export function applyCeiling(quality, ceiling) {
  const asked = idOf(quality);
  const cap = ceiling == null || ceiling === '' ? null : idOf(ceiling);
  const unchanged = { value: asked ?? quality, capped: false };
  if (!asked || !cap || cap === 'auto') return unchanged;
  if (asked === 'auto') return { value: cap, capped: true };
  const askedRank = rank(asked);
  const capRank = rank(cap);
  if (askedRank === -1 || capRank === -1) return unchanged;
  return askedRank < capRank ? { value: cap, capped: true } : unchanged;
}
