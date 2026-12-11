// @vitest-environment daylight-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import MatchGateContext from '../PianoKiosk/modes/Games/MatchGateContext.js';
import { addressingPolicyFor } from '../game-platform/addressing/addressingPolicy.js';
import { STAFF_SETTLE_MS } from '../game-platform/families/bound-action/usePromptBindings.js';

const { logs, saveGame, boards } = vi.hoisted(() => ({
  logs: [], saveGame: vi.fn(), boards: { next: null },
}));

vi.mock('../../../../../frontend/src/lib/logging/singleton.js', () => {
  const stub = {
    debug: () => {}, sampled: () => {}, log: () => {}, error: () => {},
    info: (event, data) => logs.push(['info', event, data]),
    warn: (event, data) => logs.push(['warn', event, data]),
    child: () => stub,
  };
  return { getChildLogger: () => stub, getDaylightLogger: () => stub, default: () => stub };
});

vi.mock('../game-platform/api/createPianoGameClient.js', () => ({
  createPianoGameClient: () => ({ saveGame }),
}));

// The opening board is the test's to choose; every rule after it is the real one.
vi.mock('./engine2048.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, createBoard: (rng) => (boards.next ? [...boards.next] : actual.createBoard(rng)) };
});

const { use2048Game } = await import('./use2048Game.js');

const NO_NOTES = new Map();
const notes = (pitches) => new Map(pitches.map((note) => [note, { velocity: 80 }]));
const CONFIG = { enabled: true, users: { learner_1: {} } };
const policy = (completedGames = 0, learnerId = 'learner_1') => (
  addressingPolicyFor({ config: CONFIG, learnerId, completedGames })
);
const ONE_TWO = [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const ONE_FROM_2048 = [1024, 1024, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
// Only up or right moves; up leaves no move at all, whatever tile appears.
const ONE_FROM_LOSS = [2, 4, 8, 0, 4, 8, 16, 32, 8, 16, 32, 64, 16, 32, 64, 128];

function setup({ board = ONE_TWO, policy: initial = policy(), gate = null } = {}) {
  boards.next = board;
  let props = { activeNotes: NO_NOTES, addressingPolicy: initial };
  const wrapper = ({ children }) => (
    <MatchGateContext.Provider value={gate}>{children}</MatchGateContext.Provider>
  );
  const view = renderHook((p) => use2048Game({ ...p, rng: () => 0.1 }), { initialProps: props, wrapper });
  const update = (next) => { props = { ...props, ...next }; view.rerender(props); };
  const game = () => view.result.current;
  return {
    game,
    update,
    start: () => act(() => { game().startGame(); }),
    // Play a slot's written notes, let them settle, and let go.
    play: (slot) => {
      update({ activeNotes: notes(game().prompts[slot].pitches) });
      act(() => { vi.advanceTimersByTime(STAFF_SETTLE_MS); });
      update({ activeNotes: NO_NOTES });
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  logs.length = 0;
  saveGame.mockReset();
  saveGame.mockResolvedValue({ ok: true });
});
afterEach(() => vi.useRealTimers());

describe('use2048Game', () => {
  it('starts idle, and a start deals four prompts onto a fresh board', () => {
    const t = setup();
    expect(t.game().phase).toBe('IDLE');
    t.start();
    expect(t.game().phase).toBe('PLAYING');
    expect(t.game().board).toEqual(ONE_TWO);
    expect(Object.keys(t.game().prompts)).toEqual(['left', 'down', 'up', 'right']);
    expect(logs).toContainEqual(['info', '2048.started', expect.objectContaining({ stage: 0, vocabulary: 'staff', clefs: 'grand' })]);
  });

  it('follows the day before the first move, and holds the level after it', () => {
    const t = setup();
    t.start();
    expect(t.game().level.stage).toBe(0);
    const before = t.game().prompts;

    t.update({ addressingPolicy: policy(2) });
    expect(t.game().level.stage).toBe(2);
    expect(t.game().prompts).not.toEqual(before);
    expect(t.game().prompts.up.pitches).toHaveLength(2);

    t.play('right');
    expect(t.game().moves).toEqual(['right']);
    t.update({ addressingPolicy: policy(4) });
    expect(t.game().level.stage).toBe(2);
  });

  it('logs a rematch at the level it will play, not the finished run\'s', () => {
    const t = setup({ board: ONE_FROM_2048 });
    t.start();
    t.play('left');
    expect(t.game().phase).toBe('COMPLETE');
    t.update({ addressingPolicy: policy(2) });
    logs.length = 0;
    t.start();
    expect(t.game().level.stage).toBe(2);
    expect(logs).toContainEqual(['info', '2048.started', expect.objectContaining({ stage: 2 })]);
  });

  it('a blocked direction keeps the board and the prompts', () => {
    const t = setup();
    t.start();
    const { board, prompts } = t.game();
    t.play('left');
    expect(t.game().board).toEqual(board);
    expect(t.game().prompts).toEqual(prompts);
    expect(t.game().moves).toEqual([]);
  });

  it('reports each blocked try, so the board can nudge, and a new run starts the count again', () => {
    const t = setup();
    t.start();
    expect(t.game().blocked).toEqual({ direction: null, count: 0 });
    const runId = t.game().runId;
    expect(runId).toBeTruthy();
    t.play('left');
    expect(t.game().blocked).toEqual({ direction: 'left', count: 1 });
    t.play('up');
    expect(t.game().blocked).toEqual({ direction: 'up', count: 2 });
    t.start();
    expect(t.game().runId).not.toBe(runId);
    expect(t.game().blocked).toEqual({ direction: null, count: 0 });
  });

  it('a move slides, adds a tile, records the direction and deals all four again', () => {
    const t = setup();
    t.start();
    const before = t.game().prompts;
    t.play('right');
    const { board, moves, prompts } = t.game();
    expect(board[3]).toBe(2);
    expect(board.filter(Boolean)).toHaveLength(2);
    expect(moves).toEqual(['right']);
    for (const slot of ['left', 'down', 'up', 'right']) expect(prompts[slot]).not.toEqual(before[slot]);
  });

  it('a 2048 tile wins, and the record is saved once and handed to the match gate', async () => {
    const registerCompletion = vi.fn();
    const t = setup({ board: ONE_FROM_2048, gate: { armed: false, registerCompletion } });
    t.start();
    t.play('left');
    expect(t.game().phase).toBe('COMPLETE');
    expect(t.game().bestTile).toBe(2048);
    expect(t.game().score).toBe(2048);
    await act(async () => {});

    expect(saveGame).toHaveBeenCalledTimes(1);
    const [learner, record] = saveGame.mock.calls[0];
    expect(learner).toBe('learner_1');
    expect(record).toEqual({
      game_id: expect.any(String),
      moves: ['left'],
      result: 'win',
      level: 0,
      ranked: false,
      completed: true,
      played_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      score: 2048,
      best_tile: 2048,
    });
    expect(registerCompletion).toHaveBeenCalledWith(saveGame.mock.results[0].value);
    expect(logs).toContainEqual(['info', '2048.over', { result: 'win', moves: 1, bestTile: 2048 }]);

    t.update({ addressingPolicy: policy(1) });
    await act(async () => {});
    expect(saveGame).toHaveBeenCalledTimes(1);
  });

  it('no move left loses', async () => {
    const t = setup({ board: ONE_FROM_LOSS });
    t.start();
    t.play('up');
    expect(t.game().phase).toBe('GAME_OVER');
    await act(async () => {});
    expect(saveGame).toHaveBeenCalledTimes(1);
    expect(saveGame.mock.calls[0][1]).toMatchObject({ result: 'loss', moves: ['up'], best_tile: 128 });
  });

  it('a guest saves nothing', async () => {
    const registerCompletion = vi.fn();
    const t = setup({ board: ONE_FROM_2048, policy: policy(0, null), gate: { armed: false, registerCompletion } });
    t.start();
    t.play('left');
    expect(t.game().phase).toBe('COMPLETE');
    await act(async () => {});
    expect(saveGame).not.toHaveBeenCalled();
    expect(registerCompletion).not.toHaveBeenCalled();
  });

  it('a save that comes back empty leaves the result standing, and the next run starts', async () => {
    saveGame.mockResolvedValue(null);
    const t = setup({ board: ONE_FROM_2048 });
    t.start();
    const firstRun = t.game();
    t.play('left');
    await act(async () => {});
    expect(t.game().phase).toBe('COMPLETE');
    expect(logs.some(([level, event]) => level === 'warn' && event === '2048.save-failed')).toBe(true);

    t.start();
    expect(t.game().phase).toBe('PLAYING');
    expect(t.game().moves).toEqual([]);
    expect(t.game().score).toBe(0);
    t.play('left');
    await act(async () => {});
    expect(saveGame).toHaveBeenCalledTimes(2);
    expect(saveGame.mock.calls[1][1].game_id).not.toBe(saveGame.mock.calls[0][1].game_id);
    expect(firstRun.phase).toBe('PLAYING');
  });
});
