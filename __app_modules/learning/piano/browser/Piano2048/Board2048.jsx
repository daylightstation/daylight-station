import { useCallback, useEffect, useRef, useState } from 'react';
import { advanceTiles, startTiles } from './tileTracks.js';

// The board in motion. Tiles keep their identity from move to move (see
// tileTracks), so each one is an element that slides by transform. Every
// effect here animates only transform and opacity, is a bounded number of
// small elements, and is removed by its own timer: the piano tablet pays for
// anything more on every frame. A new move never waits for an old animation.

export const SLIDE_MS = 110;
export const POP_MS = 150;
const RING_MS = 560;
const SPARK_MS = 700;
const WIN_SPARK_MS = 1600;
const MILESTONE_MS = 900; // its 720 ms run starts as the slide lands
const SHAKE_MS = 280;
const NUDGE_MS = 180;
const GAIN_MS = 900;

/** Values the first time a run makes them flash across the board. */
const MILESTONES = new Set([128, 256, 512, 1024]);
/** The smallest merge that shakes the board and throws sparks. */
const BURST_FROM = 128;
/** No more sparks than this on the board at once, however fast the moves come. */
const MAX_SPARKS = 60;

/** A colour step per tile value; past 2048 there is nothing to tell apart. */
export const tileStep = (value) => Math.min(11, Math.log2(value));

const colOf = (cell) => cell % 4;
const rowOf = (cell) => Math.floor(cell / 4);
const order = (a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1));

/**
 * The tiles for this run and move, advanced from the last ones the view drew.
 * Any jump the view did not see (a new run, a skipped move) starts over from
 * the board.
 */
function useTileTrack(runId, board, moves) {
  const ref = useRef(null);
  const boardKey = board.join(',');
  const prev = ref.current;
  if (!prev || prev.runId !== runId || prev.moveCount !== moves.length || prev.boardKey !== boardKey) {
    let next;
    if (prev && prev.runId === runId && moves.length === prev.moveCount + 1) {
      const advanced = advanceTiles(prev.tiles, moves.at(-1), board);
      next = { tiles: advanced.tiles, merges: advanced.merges };
    } else {
      next = { tiles: startTiles(board), merges: [] };
    }
    ref.current = {
      runId, moveCount: moves.length, boardKey, ...next,
      step: (prev?.step ?? 0) + 1,
      direction: moves.length ? moves.at(-1) : null,
    };
  }
  return ref.current;
}

let effectCounter = 0;
const effectId = () => { effectCounter += 1; return effectCounter; };

/** A short-lived list of effect elements, each removed by its own timer. */
function useEffectList() {
  const [items, setItems] = useState([]);
  const timers = useRef(new Set());
  const add = useCallback((list, ms) => {
    if (!list.length) return;
    const ids = new Set(list.map((item) => item.id));
    setItems((current) => [...current, ...list]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setItems((current) => current.filter((item) => !ids.has(item.id)));
    }, ms);
    timers.current.add(timer);
  }, []);
  const clear = useCallback(() => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current.clear();
    setItems([]);
  }, []);
  useEffect(() => () => { for (const timer of timers.current) clearTimeout(timer); }, []);
  return [items, add, clear];
}

/** Sparks thrown from a cell (or the board's middle), spread evenly with a little jitter. */
function sparksFor({ cell = null, value, count, win = false }) {
  const step = tileStep(value);
  return Array.from({ length: count }, (_, i) => {
    const angle = (360 / count) * i + ((i * 47) % 17) - 8;
    const reach = (win ? 52 : 19 + Math.min(step - 7, 4) * 3) * (0.7 + ((i * 7) % 6) * 0.1);
    return {
      id: effectId(), cell, step, win, angle, reach,
      // Every third spark is white-hot, the rest the merge's own colour.
      hot: i % 3 === 0,
      delay: win ? (i % 4) * 60 : 0,
    };
  });
}

/** The board's own shake or nudge, cleared after it has played. */
function useJolt() {
  const [jolt, setJolt] = useState(null);
  const timer = useRef(null);
  const play = useCallback((kind, ms) => {
    clearTimeout(timer.current);
    // Two names per jolt so a repeat restarts the animation instead of continuing it.
    setJolt((current) => ({ kind, beat: current?.kind === kind ? 1 - current.beat : 0 }));
    timer.current = setTimeout(() => setJolt(null), ms);
  }, []);
  const clear = useCallback(() => { clearTimeout(timer.current); setJolt(null); }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [jolt, play, clear];
}

/**
 * The 4x4 board: 16 empty cells, and above them one element per tile.
 *
 * @param {object} props
 * @param {string|null} props.runId a new id is a new run: every effect goes
 * @param {number[]} props.board
 * @param {string[]} props.moves the run's moves so far
 * @param {{direction: string|null, count: number}} props.blocked
 * @param {boolean} props.won the run reached 2048
 */
export function Board2048({ runId, board, moves, blocked, won }) {
  const track = useTileTrack(runId, board, moves);
  const [sparks, addSparks, clearSparks] = useEffectList();
  const [rings, addRings, clearRings] = useEffectList();
  const [milestones, addMilestones, clearMilestones] = useEffectList();
  const [jolt, playJolt, clearJolt] = useJolt();
  const seen = useRef({ runId, values: new Set(board.filter((value) => MILESTONES.has(value))), won: false });
  const lastBlocked = useRef(blocked?.count ?? 0);
  const liveSparks = useRef(0);
  liveSparks.current = sparks.length;

  // A new run: nothing of the old one stays on the board. A resumed run has
  // already made the tiles it shows; they are not "firsts" to flash again.
  useEffect(() => {
    if (seen.current.runId === runId) return;
    seen.current = { runId, values: new Set(board.filter((value) => MILESTONES.has(value))), won: false };
    clearSparks(); clearRings(); clearMilestones(); clearJolt();
  }, [runId, clearSparks, clearRings, clearMilestones, clearJolt]);

  // What this move made.
  useEffect(() => {
    if (!track.merges.length) return;
    addRings(track.merges.map(({ cell, value }) => ({ id: effectId(), cell, step: tileStep(value) })), RING_MS);
    const big = track.merges.filter(({ value }) => value >= BURST_FROM);
    if (!big.length) return;
    playJolt('shake', SHAKE_MS);
    let room = MAX_SPARKS - liveSparks.current;
    const thrown = [];
    for (const { cell, value } of big) {
      const count = Math.min(room, 12 + 2 * Math.min(tileStep(value) - 7, 4));
      if (count <= 0) break;
      thrown.push(...sparksFor({ cell, value, count }));
      room -= count;
    }
    addSparks(thrown, SPARK_MS + POP_MS);
    const firsts = big.filter(({ value }) => MILESTONES.has(value) && !seen.current.values.has(value));
    const best = firsts.reduce((top, m) => (m.value > (top?.value ?? 0) ? m : top), null);
    for (const { value } of big) seen.current.values.add(value);
    if (best) addMilestones([{ id: effectId(), value: best.value, step: tileStep(best.value) }], MILESTONE_MS);
  }, [track.step]); // eslint-disable-line react-hooks/exhaustive-deps -- once per move

  // The win: the biggest burst, behind the result card.
  useEffect(() => {
    if (!won || seen.current.won) return;
    seen.current.won = true;
    addSparks(sparksFor({ value: 2048, count: 32, win: true }), WIN_SPARK_MS);
  }, [won, addSparks]);

  // A try that moves nothing: the board leans toward it and back.
  useEffect(() => {
    const count = blocked?.count ?? 0;
    if (count > lastBlocked.current && blocked.direction) playJolt(`nudge-${blocked.direction}`, NUDGE_MS);
    lastBlocked.current = count;
  }, [blocked?.count, blocked?.direction, playJolt]);

  const tiles = [...track.tiles].sort(order);
  return (
    <div
      className="piano-2048__board"
      role="grid"
      aria-label="Board"
      data-jolt={jolt?.kind}
      data-beat={jolt ? jolt.beat : undefined}
    >
      {board.map((_, index) => (
        // eslint-disable-next-line react/no-array-index-key -- a cell's place is its identity
        <div key={index} role="gridcell" className="piano-2048__cell" />
      ))}
      <div className="piano-2048__layer" aria-hidden="true">
        {rings.map((ring) => (
          <span
            key={ring.id}
            className={`piano-2048__ring piano-2048__ring--v${ring.step}`}
            style={{ '--col': colOf(ring.cell), '--row': rowOf(ring.cell) }}
          />
        ))}
        {tiles.map((t) => {
          const kind = (t.mergedInto && 'absorbed') || (t.merged && 'merged') || (t.fresh && 'fresh') || null;
          return (
            <div
              key={t.id}
              className={`piano-2048__tile piano-2048__tile--v${tileStep(t.value)}${kind ? ` piano-2048__tile--${kind}` : ''}`}
              style={{ '--col': colOf(t.cell), '--row': rowOf(t.cell) }}
            >
              <div className="piano-2048__face">
                <span className={`piano-2048__value${t.value >= 1024 ? ' piano-2048__value--long' : ''}`}>{t.value}</span>
              </div>
            </div>
          );
        })}
        {sparks.map((s) => (
          <span
            key={s.id}
            className={`piano-2048__spark piano-2048__spark--v${s.step}${s.win ? ' piano-2048__spark--win' : ''}${s.hot ? ' piano-2048__spark--hot' : ''}`}
            style={{
              ...(s.cell === null ? {} : { '--col': colOf(s.cell), '--row': rowOf(s.cell) }),
              '--angle': `${s.angle}deg`,
              '--reach': `${s.reach}cqmin`,
              '--delay': `${s.delay}ms`,
            }}
          />
        ))}
      </div>
      {milestones.map((m) => (
        <div key={m.id} className={`piano-2048__milestone piano-2048__milestone--v${m.step}`} aria-hidden="true">{m.value}</div>
      ))}
    </div>
  );
}

/** "+N" floats off the score for each move that scored; a new run clears them. */
export function useScoreGains(runId, score) {
  const [gains, addGains, clearGains] = useEffectList();
  const last = useRef({ runId, score });
  useEffect(() => {
    const prev = last.current;
    last.current = { runId, score };
    if (prev.runId !== runId) { clearGains(); return; }
    if (score > prev.score) addGains([{ id: effectId(), gained: score - prev.score }], GAIN_MS);
  }, [runId, score, addGains, clearGains]);
  return gains;
}

export default Board2048;
