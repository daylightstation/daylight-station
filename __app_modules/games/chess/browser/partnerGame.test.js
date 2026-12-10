import { describe, expect, it } from 'vitest';
import { INITIAL_FEN } from "../../../../__capabilities/gaming/portable/rulesets/chess/index.mjs";
import { destinationsOf, headline, newGame, playersTurn, reply, restoreGame, tap } from "./partnerGame.js";

describe('a touch game against the device', () => {
  it('picks up a piece, shows where it goes, and plays the move', () => {
    let game = newGame();
    expect(headline(game)).toBe('Your move');
    game = tap(game, 'e2');
    expect(game.selected).toBe('e2');
    expect(destinationsOf(game)).toEqual(['e3', 'e4']);
    game = tap(game, 'e4');
    expect(game.moves).toEqual(['e4']);
    expect(game.lastMove).toEqual({ from: 'e2', to: 'e4' });
    expect(playersTurn(game)).toBe(false);
    expect(headline(game)).toBe('Thinking...');
  });

  it("ignores the opponent's pieces, empty squares and taps while it thinks", () => {
    const game = newGame();
    expect(tap(game, 'e7')).toBe(game);
    expect(tap(game, 'e4')).toBe(game);
    const moved = tap(tap(game, 'e2'), 'e4');
    expect(tap(moved, 'd2')).toBe(moved);
  });

  it('lets go of a piece on a second tap, and switches to another own piece', () => {
    const held = tap(newGame(), 'e2');
    expect(tap(held, 'e2').selected).toBeNull();
    expect(tap(held, 'g1').selected).toBe('g1');
  });

  it('answers with a legal move and hands the turn back', () => {
    const answered = reply(tap(tap(newGame(), 'e2'), 'e4'));
    expect(answered.moves).toHaveLength(2);
    expect(playersTurn(answered)).toBe(true);
    expect(reply(answered)).toBe(answered);
  });

  it('says who won at checkmate', () => {
    // Fool's mate: the device's black queen mates the child's white king.
    let game = newGame();
    for (const [from, to] of [['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4']]) {
      game = game.playerColor === 'w' && playersTurn(game) ? tap(tap(game, from), to) : { ...game, ...forced(game, from, to) };
    }
    expect(headline(game)).toBe('Checkmate. Good game!');
    expect(tap(game, 'e2')).toBe(game);
  });

  it('continues a stored game and refuses one it cannot read', () => {
    const played = tap(tap(newGame({ level: 'steady' }), 'd2'), 'd4');
    const back = restoreGame(JSON.parse(JSON.stringify(played)));
    expect(back.fen).toBe(played.fen);
    expect(back.level).toBe('steady');
    expect(back.selected).toBeNull();
    expect(restoreGame({ fen: 'not a position' })).toBeNull();
    expect(restoreGame(null)).toBeNull();
    expect(newGame({ level: 'nonsense' }).level).toBe('beginner');
    expect(newGame().fen).toBe(INITIAL_FEN);
  });
});

/** The black side's move, played as the opponent would, for a scripted game. */
function forced(game, from, to) {
  const asBlack = { ...game, playerColor: 'b' };
  const moved = tap(tap(asBlack, from), to);
  return { ...moved, playerColor: game.playerColor };
}
