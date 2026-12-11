/**
 * Which playback settings apply to one item, and why (spec: "How a setting is resolved").
 * Pure: every input is passed in; the first level with a value wins; the ceiling then lowers
 * quality. Every result names its source so players can say why ("480p · set for this course").
 * Every layer value is normalized; an invalid one is skipped and the next level answers.
 */
import { applyCeiling } from './applyCeiling.mjs';
import { fitQuality, bestOf } from './fitQuality.mjs';
import { settingsOf } from './vocabulary.mjs';

export const SETTING_NAMES = Object.freeze(['playbackRate', 'quality', 'autoAdjust']);
export const LEVELS = Object.freeze([
  'explicit', 'remembered', 'intent', 'rememberedDefault', 'collection', 'library', 'personClass',
]);

function classDefault(name, contentClass) {
  if (name === 'playbackRate') return { value: 1, source: 'class' };
  if (name === 'quality') return { value: contentClass === 'music' ? 'audio' : 'auto', source: 'class' };
  return { value: 'down', source: 'class' };
}

/**
 * `options` are the quality ids the item announced; the ceiling is applied first, then the
 * value is fitted to them. Null (nothing announced) leaves the value as resolved.
 */
export function resolvePlaybackSettings({ contentClass, layers = {}, ceiling = null, options = null }) {
  const valid = Object.fromEntries(LEVELS.map((l) => [l, settingsOf(Object.hasOwn(layers, l) ? layers[l] : null)]));
  const out = {};
  for (const name of SETTING_NAMES) {
    const level = LEVELS.find((l) => valid[l][name] != null);
    out[name] = level ? { value: valid[level][name], source: level } : classDefault(name, contentClass);
  }
  const { value: ceiled, capped } = applyCeiling(out.quality.value, ceiling);
  const { value, fitted } = fitQuality(ceiled, options);
  out.quality = {
    ...out.quality, value, requested: out.quality.value, capped,
    ...(Array.isArray(options) ? { best: bestOf(options), fitted } : {}),
  };
  return out;
}
