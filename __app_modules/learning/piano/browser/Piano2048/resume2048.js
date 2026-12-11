import { dealPrompts } from '../game-platform/addressing/dealPrompts.js';
import { RESUME_MAX_IDLE_MS } from '../game-platform/runtime/resumeChoice.js';
import { canMove } from './engine2048.js';

/**
 * Saving and restoring a 2048 run — the chess resume scheme, for a board the
 * moves alone cannot rebuild (every move spawns a random tile).
 *
 * The record is the chess progress record (`game_id`, `user_id`, `moves`,
 * `ended_by`, `completed`, `ended_at`) with the board, score and reading level
 * beside it, so the server's slot rules (`resumeSlot.mjs`) apply unchanged.
 * The same record is the tablet checkpoint, the server progress save, and —
 * with `ended_by: 'resigned'` — the archive of a game ended early.
 */

export const CHECKPOINT_NAMESPACE = 'gaming:piano-2048:active';
const CLOSED_NAMESPACE = 'gaming:piano-2048:closed';
const CLOSED_KEEP = 12;
const DIRECTIONS = new Set(['left', 'right', 'up', 'down']);
const CLOSING = new Set(['game_over', 'resigned', 'restarted']);
const NOT_BLOCKED = Object.freeze({ direction: null, count: 0 });
const PROBE_SLOTS = Object.freeze([
  { id: 'left', hand: 'left' }, { id: 'down', hand: 'left' }, { id: 'up', hand: 'right' }, { id: 'right', hand: 'right' },
]);

const bestOf = (board) => Math.max(0, ...board);

/** The saved ladder standing, checked; only with a saved ladder level to stand on. */
function ladderFrom(record) {
  const saved = record.ladder;
  if (!record.reading_level?.ladder || !saved || typeof saved !== 'object') return null;
  const stepMoves = Number.isInteger(saved.step_moves) && saved.step_moves >= 0 ? saved.step_moves : 0;
  return {
    stepId: String(saved.step_id ?? record.reading_level.stepId),
    stepMoves,
    climbedAt: Number.isInteger(saved.climbed_at) ? saved.climbed_at : null,
  };
}
const ownerKey = (owner) => owner || 'household';

/** The tablet checkpoint's key; a guest (no persistent profile) has the household one. */
export const checkpointKey = (owner) => `${CHECKPOINT_NAMESPACE}:${ownerKey(owner)}`;

/** One run as a record. `endedBy`: `in_progress` while playing, `resigned` when ended early. */
export function recordOf(run, { userId = null, endedBy = 'in_progress', now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  return {
    game_id: run.runId,
    user_id: userId || null,
    moves: [...run.moves],
    ended_by: endedBy,
    completed: false,
    ranked: false,
    started_at: Number.isFinite(run.startedAt) ? new Date(run.startedAt).toISOString() : null,
    ended_at: at,
    played_on: at.slice(0, 10),
    level: run.level?.stage ?? null,
    reading_level: run.level ?? null,
    score: run.score,
    best_tile: bestOf(run.board),
    board: [...run.board],
    deal_seed: run.dealSeed,
    // This game's own clock: present seconds since New game, across resumes.
    play_seconds: Math.max(0, Math.floor(run.playSeconds ?? 0)),
    // The reading-ladder step and the moves made at it (null before the first move).
    ladder: run.ladder ? {
      step_id: run.ladder.stepId, step_moves: run.ladder.stepMoves, climbed_at: run.ladder.climbedAt ?? null,
    } : null,
  };
}

const isTile = (value) => Number.isInteger(value) && (value === 0 || (value >= 2 && (value & (value - 1)) === 0));

/** A saved reading level is used only if it still deals four prompts. */
function dealsAt(level) {
  if (!level || typeof level !== 'object') return false;
  try {
    const prompts = dealPrompts(level, { slots: PROBE_SLOTS, seed: 1, previous: null });
    return PROBE_SLOTS.every(({ id }) => prompts?.[id]);
  } catch {
    return false;
  }
}

/**
 * A record back into a playable run, checked rather than trusted.
 *
 * The run keeps the level it moved at, as a live run does — a child's day can
 * have moved on to another level since, and the board in front of them was
 * built at the old one. Only a level that no longer deals at all gives way to
 * today's (`levelFallback`).
 *
 * @returns {{ ok: true, run: object, levelFallback: boolean } | { ok: false, reason: string }}
 */
export function runFromRecord(record, { liveLevel }) {
  if (!record || typeof record !== 'object') return { ok: false, reason: 'no-record' };
  if (!record.game_id) return { ok: false, reason: 'no-game-id' };
  const { board, moves, score } = record;
  if (!Array.isArray(board) || board.length !== 16 || !board.every(isTile)) return { ok: false, reason: 'bad-board' };
  if (!Array.isArray(moves) || moves.length === 0) return { ok: false, reason: 'no-moves' };
  if (!moves.every((move) => DIRECTIONS.has(move))) return { ok: false, reason: 'bad-moves' };
  if (!Number.isFinite(score) || score < 0) return { ok: false, reason: 'bad-score' };
  // A FINISHED GAME IS NOT A GAME IN PROGRESS, however it was filed.
  if (record.completed || CLOSING.has(record.ended_by) || bestOf(board) >= 2048 || !canMove(board)) {
    return { ok: false, reason: 'finished' };
  }
  const kept = dealsAt(record.reading_level);
  const startedAt = Date.parse(record.started_at);
  return {
    ok: true,
    levelFallback: !kept,
    run: {
      phase: 'PLAYING',
      runId: String(record.game_id),
      board: [...board],
      score,
      moves: [...moves],
      level: kept ? record.reading_level : liveLevel,
      dealSeed: Number.isFinite(record.deal_seed) ? record.deal_seed >>> 0 : 0,
      previousDeal: null,
      blocked: NOT_BLOCKED,
      startedAt: Number.isFinite(startedAt) ? startedAt : null,
      playSeconds: Number.isFinite(record.play_seconds) && record.play_seconds >= 0 ? Math.floor(record.play_seconds) : 0,
      ladder: kept ? ladderFrom(record) : null,
    },
  };
}

/** The checkpoint is written on every move; a failed write (quota, private mode) costs nothing but the fast path. */
export function writeCheckpoint(owner, record) {
  try {
    localStorage.setItem(checkpointKey(owner), JSON.stringify({ record }));
    return true;
  } catch {
    return false;
  }
}

export function clearCheckpoint(owner) {
  try { localStorage.removeItem(checkpointKey(owner)); } catch { /* nothing to clear */ }
}

/**
 * What this tablet has for the player, in the terms `chooseResumeSource` reads:
 * `{ present, unreadable, finished, idleMs, maxIdleMs }`, plus the record and
 * the run it restores to.
 */
export function readCheckpoint(owner, { liveLevel, now = Date.now() }) {
  let raw = null;
  try { raw = localStorage.getItem(checkpointKey(owner)); } catch { raw = null; }
  if (!raw) return { present: false };
  let record;
  try { record = JSON.parse(raw)?.record; } catch { return { present: true, unreadable: true }; }
  const restored = runFromRecord(record, { liveLevel });
  if (!restored.ok) {
    return restored.reason === 'finished'
      ? { present: true, unreadable: false, finished: true, record }
      : { present: true, unreadable: true, reason: restored.reason };
  }
  const last = Date.parse(record.ended_at);
  return {
    present: true,
    unreadable: false,
    finished: false,
    idleMs: Number.isFinite(last) ? Math.max(0, now - last) : null,
    maxIdleMs: RESUME_MAX_IDLE_MS,
    record,
    restored,
  };
}

/**
 * Games ended or finished on this tablet. The server closes them too, but the
 * request that tells it can fail, and an ended game must not come back from a
 * server copy that never heard.
 */
export function markClosedHere(owner, gameId) {
  if (!gameId) return;
  const key = `${CLOSED_NAMESPACE}:${ownerKey(owner)}`;
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    const next = [...(Array.isArray(list) ? list : []).filter((id) => id !== gameId), gameId].slice(-CLOSED_KEEP);
    localStorage.setItem(key, JSON.stringify(next));
  } catch { /* best-effort */ }
}

export function isClosedHere(owner, gameId) {
  try {
    const list = JSON.parse(localStorage.getItem(`${CLOSED_NAMESPACE}:${ownerKey(owner)}`) || '[]');
    return Array.isArray(list) && list.includes(gameId);
  } catch {
    return false;
  }
}
