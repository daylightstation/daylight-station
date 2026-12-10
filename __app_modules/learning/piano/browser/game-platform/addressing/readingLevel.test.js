import { beforeEach, describe, expect, it, vi } from 'vitest';

const warn = vi.fn();
vi.mock('../../../../../../frontend/src/lib/logging/Logger.js', () => ({
  default: () => ({ child: () => ({ warn, info: vi.fn(), debug: vi.fn(), error: vi.fn() }) }),
}));

import { readingSettings } from './readingSettings.js';
import { readingLevelFor } from './readingLevel.js';
import { managedAddressingAt } from './managedAddressing.js';
import { addressingPolicyFor } from './addressingPolicy.js';

const GAME = 'tiles-2048';

const level = (config, { learnerId = 'user_1', completedGames = 0, gameId = GAME } = {}) => (
  readingLevelFor(addressingPolicyFor({ config, learnerId, completedGames }), gameId)
);

const withUser = (entry, over = {}) => ({ enabled: true, users: { user_1: entry }, ...over });

beforeEach(() => warn.mockClear());

describe('reading settings, layer by layer', () => {
  const layered = {
    enabled: true,
    defaults: { maxTexture: 'triad' },
    games: { [GAME]: { maxTexture: 'dyad' } },
    users: { user_1: { maxTexture: 'single' } },
  };

  it('lets the learner beat the game, and the game beat the house', () => {
    expect(readingSettings(layered, 'user_1', GAME).settings.maxTexture).toBe('single');
    expect(readingSettings(layered, 'nobody', GAME).settings.maxTexture).toBe('dyad');
    expect(readingSettings(layered, 'nobody', 'chess').settings.maxTexture).toBe('triad');
  });

  it('lets a learner-and-game entry beat everything', () => {
    const raw = {
      ...layered,
      users: { user_1: { maxTexture: 'single', games: { [GAME]: { maxTexture: 'triad' } } } },
    };
    expect(readingSettings(raw, 'user_1', GAME).settings.maxTexture).toBe('triad');
    expect(readingSettings(raw, 'user_1', 'chess').settings.maxTexture).toBe('single');
  });

  it('merges key by key and drops what it cannot read, so the layer beneath wins', () => {
    const raw = {
      enabled: true,
      defaults: { vocabulary: 'chords', startStage: 2, clefs: 'bass-only', stageOffset: 1 },
      users: { user_1: { vocabulary: 'staves', startStage: 'x', clefs: 'alto', stageOffset: 'y', maxTexture: 'dyad' } },
    };
    expect(readingSettings(raw, 'user_1', GAME)).toMatchObject({
      managed: true,
      settings: { vocabulary: 'chords', startStage: 2, clefs: 'bass-only', stageOffset: 1, maxTexture: 'dyad' },
    });
  });

  it('is the floor and unmanaged when the household is not enabled', () => {
    expect(readingSettings({ ...layered, enabled: false }, 'user_1', GAME)).toMatchObject({
      managed: false,
      settings: { vocabulary: 'staff', startStage: 0, clefs: 'grand', stageOffset: 0 },
    });
    expect(readingSettings({ ...layered, enabled: false }, 'user_1', GAME).settings.maxTexture).toBeUndefined();
  });

  it('skips both user layers for a disabled learner', () => {
    const raw = withUser({ enabled: false, startStage: 4, games: { [GAME]: { startStage: 5 } } });
    expect(readingSettings(raw, 'user_1', GAME)).toMatchObject({ managed: false, settings: { startStage: 0 } });
  });
});

describe('reading level', () => {
  it('climbs with the day only for a managed learner', () => {
    const config = withUser({ startStage: 0 });
    expect(level(config, { completedGames: 3 })).toMatchObject({ stage: 3, tier: 3, texture: 'dyad' });
    expect(level(config, { learnerId: 'nobody', completedGames: 3 }).stage).toBe(0);
    expect(level(withUser({ startStage: 0, enabled: false }), { completedGames: 3 }).stage).toBe(0);
  });

  it('adds the stage offset, clamps it, and can switch the daily climb off', () => {
    expect(level(withUser({ startStage: 1, stageOffset: 2 }), { completedGames: 1 }).stage).toBe(4);
    expect(level(withUser({ stageOffset: -3 }), { completedGames: 1 }).stage).toBe(0);
    expect(level(withUser({ stageOffset: 9 })).stage).toBe(5);
    expect(level(withUser({ startStage: 1 }, { dailyEscalation: { enabled: false } }), { completedGames: 4 }).stage).toBe(1);
  });

  it('holds a capped learner under the ceiling', () => {
    expect(level(withUser({ maxTexture: 'single' }), { completedGames: 9 }))
      .toMatchObject({ texture: 'single', tier: 3, stage: 1, inversions: 'any' });
  });

  it('walks the chord table: root position, then named inversions', () => {
    expect(level(withUser({ vocabulary: 'chords', startStage: 3 })))
      .toMatchObject({ vocabulary: 'chords', texture: 'triad', tier: 2, inversions: 'root' });
    expect(level(withUser({ vocabulary: 'chords', startStage: 4 })).inversions).toBe('named');
    expect(level(withUser({ vocabulary: 'chords', startStage: 5 }))).toMatchObject({ tier: 4, inversions: 'named' });
    expect(level(withUser({ vocabulary: 'chords' }))).toMatchObject({ tier: 0, inversions: 'any' });
  });

  it('passes a single clef through and reads inverted as grand', () => {
    expect(level(withUser({ clefs: 'treble-only' })).clefs).toBe('treble-only');
    expect(level(withUser({ clefs: 'inverted' })).clefs).toBe('grand');
  });

  it('survives nonsense', () => {
    const config = withUser({ vocabulary: 'staves', startStage: 'x', maxTexture: 'huge' });
    expect(level(config)).toMatchObject({ vocabulary: 'staff', stage: 0 });
    expect(level(config, { completedGames: 9 })).toMatchObject({ stage: 5, texture: 'triad' });
  });

  it('has an answer for nobody with no config', () => {
    expect(level(null, { learnerId: null }))
      .toEqual({ vocabulary: 'staff', texture: 'single', tier: 2, clefs: 'grand', inversions: 'any', stage: 0 });
  });
});

describe('managed addressing on the layers', () => {
  const at = (config, completedGames = 0) => managedAddressingAt(config, { learnerId: 'user_1', completedGames, gameId: 'chess' });

  it('returns what it always has with no new keys', () => {
    expect(at(withUser({ vocabulary: 'staff' }), 2)).toEqual({
      scheme: null,
      vocabulary: 'staff',
      clefs: 'grand',
      x: { tier: 2, order: 'shuffled' },
      y: { tier: 2, order: 'shuffled' },
      shuffle: 'each_turn',
      inversions: undefined,
      texture: 'dyad',
      managed: { stage: 2, ceiling: 5, dailyOffset: 2, completedGames: 2 },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('is still null when no layer states a vocabulary, though the floor reads staff', () => {
    expect(at(withUser({ startStage: 2 }))).toBeNull();
    expect(at(withUser({ vocabulary: 'staves' }))).toBeNull();
  });

  it('takes a vocabulary stated by any layer, for a managed learner only', () => {
    const config = withUser({}, { games: { chess: { vocabulary: 'chords' } } });
    expect(at(config).vocabulary).toBe('chords');
    expect(managedAddressingAt(config, { learnerId: 'nobody', gameId: 'chess' })).toBeNull();
    expect(managedAddressingAt(config, { learnerId: 'user_1', gameId: 'checkers' })).toBeNull();
  });

  it('applies the stage offset of this game', () => {
    const config = withUser({ vocabulary: 'staff', games: { chess: { stageOffset: 2 } } });
    expect(at(config).managed.stage).toBe(2);
    expect(managedAddressingAt(config, { learnerId: 'user_1', gameId: 'checkers' }).managed.stage).toBe(0);
  });

  it('keeps the board on the grand staff and says it ignored a single clef', () => {
    expect(at(withUser({ vocabulary: 'staff', clefs: 'treble-only' })).clefs).toBe('grand');
    expect(warn).toHaveBeenCalledWith('piano.addressing.clefs-ignored', { learnerId: 'user_1', gameId: 'chess', clefs: 'treble-only' });
  });
});
