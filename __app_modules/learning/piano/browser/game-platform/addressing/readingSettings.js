import { CLEF_PAIRS, STAFF_TEXTURES } from './dimensions.js';

/**
 * What a child reads, merged key by key from the household's `gameAddressing`.
 *
 * Later layers win, one key at a time:
 *
 *   floor → defaults → games[gameId] → users[learnerId] → users[learnerId].games[gameId]
 *
 * A value this cannot read is dropped, so the layer beneath it still applies.
 */

const FLOOR = Object.freeze({
  vocabulary: 'staff', startStage: 0, maxTexture: undefined, clefs: 'grand', stageOffset: 0,
});

const number = (value) => {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return undefined;
  return Number.isFinite(Number(value)) ? Number(value) : undefined;
};

const oneOf = (allowed) => (value) => (allowed.includes(value) ? value : undefined);

/** Each key's reader: the value to use, or undefined to drop it. */
const READERS = Object.freeze({
  vocabulary: oneOf(['staff', 'chords']),
  startStage: (value) => {
    const read = number(value);
    return read === undefined ? undefined : Math.max(0, Math.floor(read));
  },
  maxTexture: oneOf(STAFF_TEXTURES),
  clefs: oneOf(CLEF_PAIRS),
  // Signed: a game may ask for less than the learner's standing.
  stageOffset: (value) => {
    const read = number(value);
    return read === undefined ? undefined : Math.trunc(read);
  },
});

const isObject = (value) => Boolean(value) && typeof value === 'object';

/**
 * @param {object|null} raw the household's `gameAddressing` config
 * @param {string|null} learnerId
 * @param {string} [gameId]
 * @returns {{ settings: object, managed: boolean, vocabularyStated: boolean }}
 *   `vocabularyStated` is false when `settings.vocabulary` is only the floor's.
 */
export function readingSettings(raw, learnerId, gameId) {
  const settings = { ...FLOOR };
  let vocabularyStated = false;
  if (raw?.enabled !== true) return { settings, managed: false, vocabularyStated };

  const learner = learnerId ? raw.users?.[learnerId] : null;
  const managed = isObject(learner) && learner.enabled !== false;
  const layers = [
    raw.defaults,
    raw.games?.[gameId],
    ...(managed ? [learner, learner.games?.[gameId]] : []),
  ];

  for (const layer of layers.filter(isObject)) {
    for (const [key, read] of Object.entries(READERS)) {
      const value = read(layer[key]);
      if (value === undefined) continue;
      settings[key] = value;
      if (key === 'vocabulary') vocabularyStated = true;
    }
  }

  return { settings, managed, vocabularyStated };
}

export default readingSettings;
