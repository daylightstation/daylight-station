import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getChildLogger } from '../../../../../frontend/src/lib/logging/singleton.js';
import MatchGateContext from '../PianoKiosk/modes/Games/MatchGateContext.js';
import { createPianoGameClient } from '../game-platform/api/createPianoGameClient.js';
import { readingLevelFor } from '../game-platform/addressing/readingLevel.js';
import { dealPrompts } from '../game-platform/addressing/dealPrompts.js';
import { usePromptBindings } from '../game-platform/families/bound-action/usePromptBindings.js';
import { canMove, createBoard, slide, spawn } from './engine2048.js';

export const GAME_ID = 'tiles-2048';
export const WINNING_TILE = 2048;

/** One tile per direction; left and down are read with the left hand. */
export const SLOTS = Object.freeze([
  Object.freeze({ id: 'left', hand: 'left' }),
  Object.freeze({ id: 'down', hand: 'left' }),
  Object.freeze({ id: 'up', hand: 'right' }),
  Object.freeze({ id: 'right', hand: 'right' }),
]);

const EMPTY_BOARD = Object.freeze(Array(16).fill(0));
const NOT_BLOCKED = Object.freeze({ direction: null, count: 0 });

const IDLE = Object.freeze({
  phase: 'IDLE', runId: null, board: EMPTY_BOARD, score: 0, moves: [],
  level: null, dealSeed: 0, previousDeal: null, blocked: NOT_BLOCKED,
});

let runCounter = 0;
function newRunId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  runCounter += 1;
  return uuid ?? `${GAME_ID}-${Date.now().toString(36)}-${runCounter}`;
}

const seedFrom = (rng) => Math.floor(rng() * 0x100000000) >>> 0;
const bestOf = (board) => Math.max(0, ...board);

/**
 * 2048 on the piano: four reading prompts are the four directions.
 *
 * The level follows the child's day until the first move, then holds for the
 * run. Every move deals all four prompts again; a direction that moves nothing
 * is not a move. A 2048 tile wins and ends the run; no move left loses.
 *
 * @param {object} args
 * @param {Map<number, unknown>} args.activeNotes held keys
 * @param {object} args.addressingPolicy `addressingPolicyFor` output
 * @param {() => number} [args.rng] [0, 1)
 */
export function use2048Game({ activeNotes, addressingPolicy, rng = Math.random }) {
  const logger = useMemo(
    () => getChildLogger({ component: 'piano-2048', app: 'piano-2048', sessionLog: true }),
    [],
  );
  const client = useMemo(() => createPianoGameClient(GAME_ID, { logger }), [logger]);
  const matchGate = useContext(MatchGateContext);
  const learnerId = addressingPolicy?.learnerId ?? null;

  const [run, setRun] = useState(IDLE);
  const runRef = useRef(run);
  runRef.current = run;
  const rngRef = useRef(rng);
  rngRef.current = rng;

  // The day's level, read again whenever the policy changes; a run that has
  // made its first move keeps the level it moved at.
  const liveLevel = useMemo(() => readingLevelFor(addressingPolicy, GAME_ID), [addressingPolicy]);
  const liveLevelKey = JSON.stringify(liveLevel);
  const level = run.level ?? liveLevel;
  const levelKey = run.level ? JSON.stringify(run.level) : liveLevelKey;

  const prompts = useMemo(() => (
    run.phase === 'IDLE' ? null : dealPrompts(level, {
      slots: SLOTS, seed: run.dealSeed, previous: run.previousDeal,
    })
  ), [levelKey, run.phase === 'IDLE', run.dealSeed, run.previousDeal]); // eslint-disable-line react-hooks/exhaustive-deps -- level by content
  const promptsRef = useRef(prompts);
  promptsRef.current = prompts;
  const levelRef = useRef(level);
  levelRef.current = level;
  // A new run plays the day's level; `level` may still be the last run's.
  const liveLevelRef = useRef(liveLevel);
  liveLevelRef.current = liveLevel;

  const startGame = useCallback(() => {
    const random = rngRef.current;
    const next = {
      phase: 'PLAYING',
      runId: newRunId(),
      board: createBoard(random),
      score: 0,
      moves: [],
      level: null,
      dealSeed: seedFrom(random),
      previousDeal: null,
      blocked: NOT_BLOCKED,
    };
    runRef.current = next;
    setRun(next);
    const { stage, vocabulary, clefs } = liveLevelRef.current;
    logger.info('2048.started', { stage, vocabulary, clefs });
  }, [logger]);

  const onFire = useCallback((direction) => {
    const current = runRef.current;
    if (current.phase !== 'PLAYING') return;
    const slid = slide(current.board, direction);
    if (!slid.moved) {
      // Not a move, but the board answers it: the view nudges toward it.
      const next = { ...current, blocked: { direction, count: current.blocked.count + 1 } };
      runRef.current = next;
      setRun(next);
      return;
    }
    const random = rngRef.current;
    const board = spawn(slid.board, random);
    const moves = [...current.moves, direction];
    const score = current.score + slid.gained;
    const best = bestOf(board);
    let phase = 'PLAYING';
    if (best >= WINNING_TILE) phase = 'COMPLETE';
    else if (!canMove(board)) phase = 'GAME_OVER';
    const next = {
      ...current,
      phase,
      board,
      score,
      moves,
      level: current.level ?? levelRef.current,
      dealSeed: seedFrom(random),
      previousDeal: promptsRef.current,
    };
    runRef.current = next;
    setRun(next);
    logger.info('2048.move', { direction, moves: moves.length, score, bestTile: best });
  }, [logger]);

  const { matched } = usePromptBindings(activeNotes, prompts, onFire, run.phase === 'PLAYING');

  // The result, filed once per run.
  const filedRef = useRef(null);
  useEffect(() => {
    if (run.phase !== 'COMPLETE' && run.phase !== 'GAME_OVER') return;
    if (filedRef.current === run.runId) return;
    filedRef.current = run.runId;
    const result = run.phase === 'COMPLETE' ? 'win' : 'loss';
    const bestTile = bestOf(run.board);
    logger.info('2048.over', { result, moves: run.moves.length, bestTile });
    if (!learnerId) return;
    const record = {
      game_id: run.runId,
      moves: run.moves,
      result,
      level: run.level?.stage ?? levelRef.current.stage,
      ranked: false,
      completed: true,
      played_on: new Date().toISOString().slice(0, 10),
      score: run.score,
      best_tile: bestTile,
    };
    const request = client.saveGame(learnerId, record);
    matchGate?.registerCompletion?.(request);
    Promise.resolve(request).then((response) => {
      if (!response) logger.warn('2048.save-failed', { gameId: run.runId, result, moves: run.moves.length });
    });
  }, [run, learnerId, client, matchGate, logger]);

  return {
    runId: run.runId,
    phase: run.phase,
    board: run.board,
    score: run.score,
    bestTile: bestOf(run.board),
    prompts,
    matched,
    level,
    moves: run.moves,
    blocked: run.blocked,
    startGame,
  };
}

export default use2048Game;
