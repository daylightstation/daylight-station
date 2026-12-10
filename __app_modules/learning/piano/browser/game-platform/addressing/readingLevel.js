import { PATHS, STAFF_PATH, pathStage } from './managedAddressing.js';
import { readingSettings } from './readingSettings.js';

/** Chord stages as `[tier, inversions]`. */
const CHORD_LEVELS = Object.freeze([
  [0, 'any'], [2, 'any'], [2, 'root'], [2, 'root'], [2, 'named'], [4, 'named'],
]);

/**
 * What this child reads in this game, for a game with no board to address.
 *
 * @param {object} policy `addressingPolicyFor`'s `{ config, learnerId, completedGames }`
 * @param {string} gameId
 * @returns {{ vocabulary: string, texture: string, tier: number, clefs: string, inversions: string, stage: number }}
 */
export function readingLevelFor(policy, gameId) {
  const raw = policy?.config;
  const { settings, managed } = readingSettings(raw, policy?.learnerId, gameId);
  const { vocabulary } = settings;
  const { stage } = pathStage(PATHS[vocabulary], settings, {
    dailyEscalation: raw?.dailyEscalation, managed, completedGames: policy?.completedGames,
  });
  const clefs = settings.clefs === 'inverted' ? 'grand' : settings.clefs;

  if (vocabulary === 'chords') {
    const [tier, inversions] = CHORD_LEVELS[stage];
    return { vocabulary, texture: 'triad', tier, clefs, inversions, stage };
  }
  const { tier, texture } = STAFF_PATH[stage];
  return { vocabulary, texture, tier, clefs, inversions: 'any', stage };
}

export default readingLevelFor;
