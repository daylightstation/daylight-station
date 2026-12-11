/** The device and network ceiling: it lowers quality, never raises it (spec: "ceiling"). */
import { QUALITY_LADDER_IDS } from './vocabulary.mjs';

const rank = (id) => QUALITY_LADDER_IDS.indexOf(id);

export function applyCeiling(quality, ceiling) {
  if (!ceiling) return { value: quality, capped: false };
  if (quality === 'auto') return { value: ceiling, capped: true };
  if (rank(quality) < rank(ceiling)) return { value: ceiling, capped: true };
  return { value: quality, capped: false };
}
