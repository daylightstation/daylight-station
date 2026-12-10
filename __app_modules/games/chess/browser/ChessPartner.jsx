import { useCallback, useEffect, useMemo, useState } from 'react';
import ChessBoard from "./ChessBoard.jsx";
import {
  PARTNER_LEVELS, destinationsOf, headline, levelLabel, newGame, playersTurn, reply, restoreGame, statusOf, tap,
} from "./partnerGame.js";
import "./ChessPartner.scss";

/** How long the opponent seems to think: an instant answer reads as no answer. */
const REPLY_DELAY_MS = 500;

const storageKey = (userId) => `chess-partner:${userId || 'guest'}`;

function load(storage, userId) {
  try {
    return restoreGame(JSON.parse(storage?.getItem(storageKey(userId)) ?? 'null'));
  } catch {
    return null;
  }
}

/**
 * A chess game against the device, by touch, for one player.
 *
 * The board is the household's shared ChessBoard; the opponent is the portable
 * one, so it plays with no network. The game is kept per player in
 * `storage` (localStorage), so closing the page and coming back continues it.
 */
export default function ChessPartner({ userId = null, storage = globalThis.localStorage, replyDelayMs = REPLY_DELAY_MS }) {
  const [game, setGame] = useState(() => load(storage, userId) ?? newGame());
  const [level, setLevel] = useState(game.level);

  useEffect(() => {
    try { storage?.setItem(storageKey(userId), JSON.stringify(game)); } catch { /* full or blocked: play on */ }
  }, [game, storage, userId]);

  // The opponent answers after a short pause whenever it is its turn.
  useEffect(() => {
    const status = statusOf(game);
    if (!status || status.game_over || status.turn === game.playerColor) return undefined;
    const timer = setTimeout(() => setGame((g) => reply(g)), replyDelayMs);
    return () => clearTimeout(timer);
  }, [game, replyDelayMs]);

  const onSelect = useCallback((square) => setGame((g) => tap(g, square)), []);
  const status = statusOf(game);
  const destinations = useMemo(() => destinationsOf(game), [game]);
  const startOver = () => setGame(newGame({ level }));

  return (
    <section className="chess-partner" aria-label="Chess">
      <header className="chess-partner__head">
        <p className="chess-partner__headline" role="status">{headline(game)}</p>
        <span className="chess-partner__level">{levelLabel(game.level)}</span>
      </header>
      <ChessBoard
        fen={game.fen}
        status={status}
        orientation={game.playerColor === 'b' ? 'black' : 'white'}
        selected={game.selected}
        destinations={destinations}
        lastMove={game.lastMove}
        promotedSquare={game.lastMove?.promotion ? game.lastMove.to : null}
        onSelect={playersTurn(game) ? onSelect : null}
        className="chess-partner__board"
      />
      <footer className="chess-partner__foot">
        <div className="chess-partner__levels" role="group" aria-label="Opponent">
          {PARTNER_LEVELS.map((id) => (
            <button
              key={id}
              type="button"
              className={`chess-partner__chip${id === level ? ' is-on' : ''}`}
              aria-pressed={id === level}
              onClick={() => setLevel(id)}
            >
              {levelLabel(id)}
            </button>
          ))}
        </div>
        <button type="button" className="chess-partner__new" onClick={startOver}>New game</button>
      </footer>
    </section>
  );
}
