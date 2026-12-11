import { applyMove, describePosition, INITIAL_FEN } from '../../../../../__capabilities/gaming/portable/rulesets/chess/engine.mjs';
import { playedMoves } from '../../../../games/chess/portable/resumeSlot.mjs';
import { chooseResumeSource } from '../game-platform/runtime/resumeChoice.js';

/**
 * Turn an archived/server game record back into the moves that rebuild it.
 *
 * The record keeps SAN and from/to for every move but not the promotion piece,
 * so it is read back out of the SAN (`e8=Q`). Taken-back moves are not
 * replayed: the board is the played line. The replay is checked against the
 * engine move by move and against `final_fen`; a record that does not replay
 * is refused rather than half-restored.
 *
 * @returns {{ ok: true, moves: Array, finalFen: string, fenMatches: boolean|null, gameOver: boolean }
 *          | { ok: false, reason: string, ply?: number }}
 */
export function replayArchivedGame(record) {
  const initialFen = record?.initial_fen || INITIAL_FEN;
  const line = playedMoves(record);
  if (!line.length) return { ok: false, reason: 'no-moves' };
  let fen = initialFen;
  const moves = [];
  for (const entry of line) {
    const promotion = /=([QRBNqrbn])/.exec(entry.san || '')?.[1]?.toLowerCase();
    const applied = applyMove(fen, { from: entry.from, to: entry.to, ...(promotion ? { promotion } : {}) });
    if (applied.error) return { ok: false, reason: 'illegal-move', ply: entry.ply };
    fen = applied.fen;
    moves.push({ from: entry.from, to: entry.to, promotion: promotion || 'q' });
  }
  return {
    ok: true,
    moves,
    finalFen: fen,
    fenMatches: record?.final_fen ? record.final_fen === fen : null,
    gameOver: !!describePosition(fen)?.game_over,
  };
}

// The rule is shared with every resumable piano game; chess re-exports it.
export { chooseResumeSource };

export default { replayArchivedGame, chooseResumeSource };
