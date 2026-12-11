import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getChildLogger } from '../../../../../frontend/src/lib/logging/singleton.js';
import MatchGateContext from '../PianoKiosk/modes/Games/MatchGateContext.js';
import GameBudgetContext from '../PianoKiosk/modes/Games/GameBudgetContext.js';
import { activitySignal } from '../PianoKiosk/activitySignal.js';
import { isPersistentUser } from '../PianoKiosk/pianoUser.js';
import { createPianoGameClient } from '../game-platform/api/createPianoGameClient.js';
import { readingLevelFor } from '../game-platform/addressing/readingLevel.js';
import { dealPrompts } from '../game-platform/addressing/dealPrompts.js';
import { climbLadder, ladderLevel, readingLadderFor } from '../game-platform/addressing/readingLadder.js';
import { usePromptBindings } from '../game-platform/families/bound-action/usePromptBindings.js';
import {
  askResumeServer, chooseResumeSource, PROGRESS_DEBOUNCE_MS, SERVER_ASK_TIMEOUT_MS,
} from '../game-platform/runtime/resumeChoice.js';
import { canMove, createBoard, slide, spawn } from './engine2048.js';
import {
  clearCheckpoint, isClosedHere, markClosedHere, readCheckpoint, recordOf, runFromRecord, writeCheckpoint,
} from './resume2048.js';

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

// `owner` is undefined until a run is opened: the player the run belongs to,
// null for a guest. Saves go to the run's owner, never to whoever is live.
const IDLE = Object.freeze({
  phase: 'IDLE', runId: null, board: EMPTY_BOARD, score: 0, moves: [],
  level: null, dealSeed: 0, previousDeal: null, blocked: NOT_BLOCKED, owner: undefined, startedAt: null,
  playSeconds: 0, ladder: null,
});

/** The kiosk's "child is present" window, when no host says otherwise (useGameBudgetMeter's default). */
export const DEFAULT_IDLE_AFTER_SECONDS = 90;
const CLOCK_TICK_MS = 1000;
// The tablet copy follows the clock between moves this often, so a reload
// mid-thought loses at most this much of it.
const CLOCK_CHECKPOINT_EVERY = 5;

let runCounter = 0;
function newRunId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  runCounter += 1;
  return uuid ?? `${GAME_ID}-${Date.now().toString(36)}-${runCounter}`;
}

const seedFrom = (rng) => Math.floor(rng() * 0x100000000) >>> 0;
const bestOf = (board) => Math.max(0, ...board);
const ownerOf = (learnerId) => (isPersistentUser(learnerId) ? learnerId : null);

/**
 * 2048 on the piano: four reading prompts are the four directions.
 *
 * The level follows the child's day until the first move, then holds for the
 * run. Every move deals all four prompts again; a direction that moves nothing
 * is not a move. A 2048 tile wins and ends the run; no move left loses.
 *
 * SAVED AFTER EVERY MOVE, the chess way: the tablet checkpoint at once, the
 * server's copy a moment later (debounced, flushed on page-hide and unmount).
 * `openGame` picks the player's unfinished game back up — the server is the
 * source of truth, the checkpoint the fallback, by the shared
 * `chooseResumeSource`. A game can be ended early (`askEnd` → `confirmEnd`):
 * filed as `resigned`, which closes it for good and, as in chess, counts as
 * neither a win nor a loss.
 *
 * @param {object} args
 * @param {Map<number, unknown>} args.activeNotes held keys
 * @param {object} args.addressingPolicy `addressingPolicyFor` output
 * @param {() => number} [args.rng] [0, 1)
 * @param {boolean} [args.movesAnswerEnd] a host with no touch button (the office
 *   screen): while "End this game?" is asked, a played move answers "keep playing"
 * @param {boolean} [args.inputPaused] the host's launcher is over the game: the
 *   keys are the launcher's, so no card plays (re-armed only once all keys are up)
 */
export function use2048Game({ activeNotes, addressingPolicy, rng = Math.random, movesAnswerEnd = false, inputPaused = false }) {
  const logger = useMemo(
    () => getChildLogger({ component: 'piano-2048', app: 'piano-2048', sessionLog: true }),
    [],
  );
  const client = useMemo(() => createPianoGameClient(GAME_ID, { logger }), [logger]);
  const matchGate = useContext(MatchGateContext);
  const owner = ownerOf(addressingPolicy?.learnerId ?? null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;

  const [run, setRun] = useState(IDLE);
  const runRef = useRef(run);
  runRef.current = run;
  const rngRef = useRef(rng);
  rngRef.current = rng;
  const [resuming, setResuming] = useState(false);
  const [endAsked, setEndAsked] = useState(false);
  const endAskedRef = useRef(false);

  const commit = useCallback((next) => {
    runRef.current = next;
    setRun(next);
  }, []);

  // THE READING LADDER (`readingLadder.js`): every game starts at the child's
  // start step and climbs one step every N moves, never past their cap. A
  // child on the chord track has no ladder and keeps `readingLevelFor`.
  // Read again whenever the policy changes; a run that has made its first
  // move keeps the step it is on.
  const liveLadder = useMemo(() => readingLadderFor(addressingPolicy, GAME_ID), [addressingPolicy]);
  const liveLadderRef = useRef(liveLadder);
  liveLadderRef.current = liveLadder;
  const liveLevel = useMemo(() => (
    liveLadder ? ladderLevel(liveLadder.steps, liveLadder.start) : readingLevelFor(addressingPolicy, GAME_ID)
  ), [addressingPolicy, liveLadder]);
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
  const movesAnswerEndRef = useRef(movesAnswerEnd);
  movesAnswerEndRef.current = movesAnswerEnd;

  // Where this run stands on the ladder: its own record once it has moved (a
  // resumed run brings it), else the child's start step.
  const ladderState = useMemo(() => {
    if (!liveLadder || (run.level && !run.level.ladder)) return null;
    const { steps, start } = liveLadder;
    const stepId = run.ladder?.stepId ?? (run.level?.ladder ? run.level.stepId : steps[start].id);
    return {
      stepId,
      index: steps.findIndex((step) => step.id === stepId),
      stepMoves: run.ladder?.stepMoves ?? 0,
      climbedAt: run.ladder?.climbedAt ?? null,
    };
  }, [liveLadder, run.ladder, run.level]);
  const ladderStateRef = useRef(ladderState);
  ladderStateRef.current = ladderState;

  // ─── The server's copy, refreshed a moment after each move ───────────
  const progressTimerRef = useRef(null);
  const progressPendingRef = useRef(false);
  const cancelProgress = useCallback(() => {
    clearTimeout(progressTimerRef.current);
    progressTimerRef.current = null;
    progressPendingRef.current = false;
  }, []);
  const sendProgress = useCallback((useBeacon = false) => {
    cancelProgress();
    const current = runRef.current;
    if (!current.owner || current.phase !== 'PLAYING' || !current.moves.length) return;
    const record = recordOf(current, { userId: current.owner });
    if (useBeacon && client.beaconProgress(record)) return;
    Promise.resolve(client.saveProgress(record)).catch(() => {});
  }, [cancelProgress, client]);
  const scheduleProgress = useCallback((current) => {
    cancelProgress();
    if (!current.owner) return; // a guest is not kept on the server
    progressPendingRef.current = true;
    progressTimerRef.current = setTimeout(() => sendProgress(false), PROGRESS_DEBOUNCE_MS);
  }, [cancelProgress, sendProgress]);

  useEffect(() => {
    const onPageHide = (event) => {
      // A BFCache pagehide is suspension, not departure.
      if (event?.persisted === true) return;
      const current = runRef.current;
      if (current.phase === 'PLAYING' && current.moves.length) {
        writeCheckpoint(current.owner, recordOf(current, { userId: current.owner }));
        sendProgress(true);
      }
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [sendProgress]);
  // Leaving by "Games" — or the time-up screen taking the game's place —
  // unmounts: the game as it stands (board and clock) goes now, not never.
  useEffect(() => () => {
    const current = runRef.current;
    if (current.phase === 'PLAYING' && current.moves.length) {
      writeCheckpoint(current.owner, recordOf(current, { userId: current.owner }));
      sendProgress(false);
    }
    clearTimeout(progressTimerRef.current);
  }, [sendProgress]);

  // A newer open or start owns the board; an older one that resolves late stands down.
  const generationRef = useRef(0);
  const openingForRef = useRef(undefined);

  const startGame = useCallback(() => {
    generationRef.current += 1;
    openingForRef.current = undefined;
    setResuming(false);
    endAskedRef.current = false;
    setEndAsked(false);
    cancelProgress();
    const who = ownerRef.current;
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
      owner: who,
      startedAt: Date.now(),
      playSeconds: 0,
      ladder: null,
    };
    commit(next);
    const { stage, vocabulary, clefs, stepId } = liveLevelRef.current;
    logger.info('2048.started', { stage, vocabulary, clefs, step: stepId ?? null });
  }, [cancelProgress, commit, logger]);

  /**
   * Open the game: the player's unfinished run if there is one, else a new run.
   * The same decision chess makes (`chooseResumeSource`): the server copy is
   * the truth, the tablet checkpoint the fast path and the fallback.
   */
  const openGame = useCallback(async () => {
    const generation = ++generationRef.current;
    const who = ownerRef.current;
    openingForRef.current = who;
    setResuming(true);
    const live = liveLevelRef.current;
    const serverAsk = who
      ? askResumeServer((id) => client.fetchResumable(id), who)
      : Promise.resolve({ outcome: 'not-asked' });
    const local = readCheckpoint(who, { liveLevel: live });
    const asked = await serverAsk;
    if (generation !== generationRef.current) {
      logger.info('2048.resume.superseded', { userId: who });
      return;
    }
    let server = asked.outcome === 'answered' ? asked.body : null;
    let serverKind = asked.outcome === 'answered' ? (server?.game ? 'game' : 'none') : asked.outcome;
    if (serverKind === 'timeout') logger.warn('2048.resume.server-timeout', { userId: who, timeoutMs: SERVER_ASK_TIMEOUT_MS });
    if (serverKind === 'error') logger.warn('2048.resume.server-error', { userId: who });
    let fromServer = null;
    if (server?.game) {
      const restored = runFromRecord(server.game.record, { liveLevel: live });
      const unusable = !restored.ok ? restored.reason
        : isClosedHere(who, server.game.game_id) ? 'closed-here' : null;
      if (unusable) {
        logger.warn('2048.resume.server-copy-unusable', { userId: who, gameId: server.game.game_id, reason: unusable });
        server = null;
        serverKind = 'none';
      } else {
        fromServer = restored;
      }
    }
    if (local.present && !local.unreadable && !local.finished && fromServer) {
      // Run ids survive a resume, so "continues" is the same game, as far or further.
      local.continuesServer = local.record.game_id === server.game.game_id
        && local.record.moves.length >= server.game.record.moves.length;
    }
    const choice = chooseResumeSource({ local, server });
    let restored = null;
    if (choice.source === 'server') restored = fromServer;
    else if (choice.source === 'local') restored = local.restored;
    if (choice.discardLocal) {
      logger.info('2048.resume.local-discarded', {
        userId: who, reason: choice.discardLocal, idleMs: local.idleMs ?? null, serverGameId: server?.game?.game_id ?? null,
      });
    }
    if (choice.keptStale) logger.info('2048.resume.stale-kept', { userId: who, reason: choice.keptStale, idleMs: local.idleMs ?? null });
    if (!restored && local.present) clearCheckpoint(who);
    logger.info('2048.resume.decision', {
      userId: who,
      persistent: Boolean(who),
      localPresent: Boolean(local.present),
      localAgeMs: local.idleMs ?? null,
      server: serverKind,
      chosen: restored ? choice.source : 'new',
      gameId: restored?.run.runId ?? null,
      moves: restored?.run.moves.length ?? 0,
      levelFallback: restored?.levelFallback ?? false,
    });
    openingForRef.current = undefined;
    setResuming(false);
    if (!restored) {
      startGame();
      return;
    }
    // The tablet copy follows the game it now holds, as the server had it.
    if (choice.source === 'server') writeCheckpoint(who, server.game.record);
    commit({ ...restored.run, owner: who });
  }, [client, commit, logger, startGame]);

  // A NEW PLAYER, mid-game. A board with moves on it stays its player's (as a
  // chess board does): saves keep going to them and nothing reaches the new
  // player. A run nobody has moved on yet is opened again for whoever is here.
  const openedRef = useRef(false);
  if (run.owner !== undefined || resuming) openedRef.current = true;
  useEffect(() => {
    if (!openedRef.current) return;
    const current = runRef.current;
    const holder = openingForRef.current !== undefined ? openingForRef.current : current.owner;
    if (holder === undefined || holder === owner) return;
    if (current.moves.length > 0) {
      logger.warn('2048.resume.late-identity-ignored', { from: current.owner, to: owner });
      return;
    }
    openGame();
  }, [owner]); // eslint-disable-line react-hooks/exhaustive-deps -- on a change of player only

  // ─── This game's clock ───────────────────────────────────────────────
  // Present seconds since New game, by the same rule the day's meter counts
  // (activity in the last `idleAfterSeconds`; a move counts as activity too,
  // for a screen with no kiosk to report it). Saved with the game, so leaving
  // and reloading keep it; time away is never counted because nothing ticks.
  const budget = useContext(GameBudgetContext);
  const idleAfterMs = (Number.isFinite(budget?.idleAfterSeconds) && budget.idleAfterSeconds > 0
    ? budget.idleAfterSeconds : DEFAULT_IDLE_AFTER_SECONDS) * 1000;
  const idleAfterRef = useRef(idleAfterMs);
  idleAfterRef.current = idleAfterMs;
  const lastMoveAtRef = useRef(0);
  const clocking = run.phase === 'PLAYING';
  useEffect(() => {
    if (!clocking) return undefined;
    const timer = setInterval(() => {
      const current = runRef.current;
      if (current.phase !== 'PLAYING') return;
      const lastActivity = Math.max(activitySignal.lastActivityAt(), lastMoveAtRef.current);
      if (Date.now() - lastActivity >= idleAfterRef.current) return;
      const next = { ...current, playSeconds: (current.playSeconds ?? 0) + 1 };
      commit(next);
      if (next.moves.length && next.playSeconds % CLOCK_CHECKPOINT_EVERY === 0) {
        writeCheckpoint(next.owner, recordOf(next, { userId: next.owner }));
      }
    }, CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, [clocking, run.runId, commit]);

  const onFire = useCallback((direction) => {
    const current = runRef.current;
    if (current.phase !== 'PLAYING') return;
    if (endAskedRef.current) {
      // Only where no touch button asks: a move is the answer "keep playing".
      if (!movesAnswerEndRef.current) return;
      endAskedRef.current = false;
      setEndAsked(false);
      logger.info('2048.end.cancelled', { gameId: current.runId, by: 'move' });
    }
    lastMoveAtRef.current = Date.now();
    const slid = slide(current.board, direction);
    if (!slid.moved) {
      // Not a move, but the board answers it: the view nudges toward it.
      commit({ ...current, blocked: { direction, count: current.blocked.count + 1 } });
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
    let level = current.level ?? levelRef.current;
    let ladder = current.ladder;
    const standing = ladderStateRef.current;
    const config = liveLadderRef.current;
    if (standing && config) {
      // A step that is no longer in the household's list is kept, not climbed.
      const climb = standing.index >= 0
        ? climbLadder(standing, config)
        : { index: standing.index, stepMoves: standing.stepMoves + 1, climbed: false };
      const stepId = climb.climbed ? config.steps[climb.index].id : standing.stepId;
      if (climb.climbed) {
        level = ladderLevel(config.steps, climb.index);
        logger.info('2048.step-up', { from: standing.stepId, to: stepId, moves: moves.length });
      }
      ladder = { stepId, stepMoves: climb.stepMoves, climbedAt: climb.climbed ? moves.length : standing.climbedAt };
    }
    const next = {
      ...current,
      phase,
      board,
      score,
      moves,
      level,
      ladder,
      dealSeed: seedFrom(random),
      previousDeal: promptsRef.current,
    };
    // Saved before it is shown: a reload a moment after the move keeps it.
    if (phase === 'PLAYING') {
      writeCheckpoint(next.owner, recordOf(next, { userId: next.owner }));
      scheduleProgress(next);
    } else {
      cancelProgress();
      clearCheckpoint(next.owner);
      markClosedHere(next.owner, next.runId);
    }
    commit(next);
    logger.info('2048.move', { direction, moves: moves.length, score, bestTile: best });
  }, [cancelProgress, commit, logger, scheduleProgress]);

  const { matched } = usePromptBindings(
    activeNotes, prompts, onFire, run.phase === 'PLAYING' && !inputPaused && (!endAsked || movesAnswerEnd),
  );

  // ─── Ending a game early: ask, then do ───────────────────────────────
  const askEnd = useCallback(() => {
    if (endAskedRef.current || runRef.current.phase !== 'PLAYING') return;
    endAskedRef.current = true;
    setEndAsked(true);
    logger.info('2048.end.asked', { gameId: runRef.current.runId, moves: runRef.current.moves.length });
  }, [logger]);

  const keepPlaying = useCallback(() => {
    if (!endAskedRef.current) return;
    endAskedRef.current = false;
    setEndAsked(false);
    logger.info('2048.end.cancelled', { gameId: runRef.current.runId });
  }, [logger]);

  const confirmEnd = useCallback(() => {
    // Taken once: a second tap finds the question already answered.
    if (!endAskedRef.current) return;
    endAskedRef.current = false;
    setEndAsked(false);
    const current = runRef.current;
    if (current.phase !== 'PLAYING') return;
    cancelProgress();
    clearCheckpoint(current.owner);
    markClosedHere(current.owner, current.runId);
    commit({ ...current, phase: 'ENDED' });
    const bestTile = bestOf(current.board);
    logger.info('2048.ended', { gameId: current.runId, moves: current.moves.length, score: current.score, bestTile });
    // Filed like a chess resignation: archived, closed on the server, and
    // never sent as a finished game — it earns no day credit.
    if (!current.moves.length) return;
    const record = recordOf(current, { userId: current.owner, endedBy: 'resigned' });
    Promise.resolve(client.archiveGame(record)).then((response) => {
      if (!response) logger.warn('2048.end.archive-failed', { gameId: current.runId });
    }).catch(() => {});
  }, [cancelProgress, client, commit, logger]);

  // The result, filed once per run.
  const filedRef = useRef(null);
  useEffect(() => {
    if (run.phase !== 'COMPLETE' && run.phase !== 'GAME_OVER') return;
    if (filedRef.current === run.runId) return;
    filedRef.current = run.runId;
    const result = run.phase === 'COMPLETE' ? 'win' : 'loss';
    const bestTile = bestOf(run.board);
    logger.info('2048.over', { result, moves: run.moves.length, bestTile });
    const learnerId = run.owner;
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
  }, [run, client, matchGate, logger]);

  return {
    runId: run.runId,
    phase: run.phase,
    board: run.board,
    score: run.score,
    bestTile: bestOf(run.board),
    prompts,
    matched,
    level,
    // The step, its moves so far, and the move it was reached at (null: the start).
    ladder: ladderState && liveLadder ? {
      ...ladderState,
      label: level?.label ?? null,
      climbEveryMoves: liveLadder.climbEveryMoves,
      atCap: ladderState.index >= liveLadder.cap,
    } : null,
    moves: run.moves,
    blocked: run.blocked,
    resuming,
    endAsked,
    playSeconds: run.playSeconds ?? 0,
    startGame,
    openGame,
    askEnd,
    keepPlaying,
    confirmEnd,
  };
}

export default use2048Game;
