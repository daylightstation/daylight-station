/**
 * GameBudgetContext — the day's game time, for a game that shows it.
 *
 * The host (Games.jsx) owns the one budget meter across every piano game; a
 * game only READS it, to show "today" and "time left" beside its own clock.
 * `null` outside the kiosk (the office screen, PianoVisualizer): no meter, so
 * the game shows no day clocks rather than a made-up number.
 *
 * The value:
 *   `limited`          — does any limit apply to this child today?
 *   `secondsLeft`      — time left today (meaningful only when `limited`)
 *   `todaySeconds`     — all piano games today, counted present time; null until known
 *   `warn`             — inside the low-time window
 *   `idleAfterSeconds` — the "child is actually present" rule the count uses
 */
import { createContext } from 'react';

const GameBudgetContext = createContext(null);

const METER_REPORTING = new Set(['playing', 'warning', 'idle-paused', 'depleted', 'device-depleted']);

/**
 * The context value for a `useGameBudgetMeter` result: the day's clocks once
 * the meter has an answer — never a made-up "0:00 left" while it is opening,
 * off, or failed open (null then).
 */
export function gameBudgetFrom(meter) {
  if (!meter || !METER_REPORTING.has(meter.state)) return null;
  return {
    limited: meter.limited, secondsLeft: meter.secondsLeft, todaySeconds: meter.todaySeconds,
    warn: meter.warn, idleAfterSeconds: meter.idleAfterSeconds,
  };
}

export default GameBudgetContext;
