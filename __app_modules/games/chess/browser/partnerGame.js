import {
  INITIAL_FEN, applyMove, describePosition, fenToPosition, legalDestinations,
} from "../../../../__capabilities/gaming/portable/rulesets/chess/index.mjs";
import { DIFFICULTIES, chooseMove } from "../../../../__capabilities/gaming/portable/rulesets/chess/opponent.mjs";

/**
 * A touch game against the portable opponent: tap a piece, tap where it goes,
 * and the opponent answers on the same device. No server: it plays offline.
 *
 * Pure. A game is a plain object, so a host can keep it in localStorage and a
 * reload continues where the child left off.
 */

export const PARTNER_LEVELS = Object.freeze(Object.keys(DIFFICULTIES));
export const levelLabel = (level) => DIFFICULTIES[level]?.label ?? level;

export function newGame({ level = 'beginner', playerColor = 'w' } = {}) {
  return {
    fen: INITIAL_FEN,
    level: DIFFICULTIES[level] ? level : 'beginner',
    playerColor: playerColor === 'b' ? 'b' : 'w',
    moves: [],
    lastMove: null,
    selected: null,
  };
}

/** A stored game, or null when it is not one this version can continue. */
export function restoreGame(value) {
  if (!value || typeof value !== 'object' || typeof value.fen !== 'string') return null;
  if (!describePosition(value.fen)) return null;
  return {
    ...newGame({ level: value.level, playerColor: value.playerColor }),
    fen: value.fen,
    moves: Array.isArray(value.moves) ? value.moves.filter((m) => typeof m === 'string') : [],
    lastMove: value.lastMove?.from && value.lastMove?.to ? { from: value.lastMove.from, to: value.lastMove.to } : null,
  };
}

export const statusOf = (game) => describePosition(game.fen);

export function playersTurn(game) {
  const status = statusOf(game);
  return Boolean(status && !status.game_over && status.turn === game.playerColor);
}

/** Where the selected piece may go. */
export function destinationsOf(game) {
  if (!game.selected) return [];
  return legalDestinations(game.fen, game.selected)[game.selected] ?? [];
}

function play(game, from, to) {
  // A pawn reaching the last rank becomes a queen: the board marks the square.
  const result = applyMove(game.fen, { from, to, promotion: 'q' });
  if (result.error || !result.move) return game;
  return {
    ...game,
    fen: result.fen,
    moves: [...game.moves, result.move.san],
    lastMove: { from, to, ...(result.move.promotion ? { promotion: true } : {}) },
    selected: null,
  };
}

/** A tap on a square: pick up a piece, move the one held, or let go. */
export function tap(game, square) {
  if (!playersTurn(game)) return game;
  if (game.selected && destinationsOf(game).includes(square)) return play(game, game.selected, square);
  const piece = fenToPosition(game.fen)?.[square];
  const own = piece && piece[0] === game.playerColor;
  if (own && square !== game.selected && (legalDestinations(game.fen, square)[square] ?? []).length > 0) {
    return { ...game, selected: square };
  }
  return game.selected ? { ...game, selected: null } : game;
}

/** The opponent's answer, when it is the opponent's turn; otherwise the same game. */
export function reply(game) {
  const status = statusOf(game);
  if (!status || status.game_over || status.turn === game.playerColor) return game;
  const move = chooseMove(game.fen, { difficulty: game.level, seed: game.moves.length });
  return move ? play(game, move.from, move.to) : game;
}

/** One line for the child: whose move, check, or how it ended. */
export function headline(game) {
  const status = statusOf(game);
  if (!status) return '';
  if (status.game_over) {
    if (status.outcome === 'checkmate') return status.winner === game.playerColor ? 'Checkmate. You won!' : 'Checkmate. Good game!';
    return 'A draw. Good game!';
  }
  if (status.turn !== game.playerColor) return 'Thinking...';
  return status.check ? 'Check! Your move' : 'Your move';
}
