import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowBigDownFilled, IconArrowBigLeftFilled, IconArrowBigRightFilled, IconArrowBigUpFilled, IconCheck, IconDoorExit,
} from '@tabler/icons-react';
import { getChildLogger } from '../../../../../frontend/src/lib/logging/singleton.js';
import PianoGameHost from '../game-platform/host/PianoGameHost.jsx';
import { ActionStaff } from '../game-platform/families/bound-action/ActionStaff.jsx';
import { diatonicStaffShape } from '../game-platform/addressing/buildScheme.js';
import { STAFF_TIERS } from '../game-platform/addressing/dimensions.js';
import { useAnyKeyToContinue } from '../game-platform/input/useAnyKeyToContinue.js';
import { useMatchRematch } from '../game-platform/host/useMatchRematch.js';
import { usePianoRunSession } from '../game-platform/runtime/usePianoRunSession.js';
import { useAutoGameLifecycle } from '../useAutoGameLifecycle.js';
import { computeKeyboardRange, resolveBoardRange } from '../noteUtils.js';
import { useSoloKeyTap } from '../game-platform/input/useSoloKeyTap.js';
import { GameButton } from '../game-platform/chrome/index.js';
import { GAME_ID, use2048Game } from './use2048Game.js';
import { Board2048, tileStep, useScoreGains } from './Board2048.jsx';
import End2048Sheet from './End2048Sheet.jsx';
import GameBudgetContext from '../PianoKiosk/modes/Games/GameBudgetContext.js';
import './Piano2048.scss';

/** Icon and accessible name for each direction's tile. */
export const DIRECTION_CHROME = {
  left: { icon: <IconArrowBigLeftFilled className="action-icon" />, label: 'Slide left' },
  down: { icon: <IconArrowBigDownFilled className="action-icon" />, label: 'Slide down' },
  up: { icon: <IconArrowBigUpFilled className="action-icon" />, label: 'Slide up' },
  right: { icon: <IconArrowBigRightFilled className="action-icon" />, label: 'Slide right' },
};

/** Chords are matched by pitch class, so any octave of C3-C5 plays them. */
const CHORD_SPAN = Object.freeze({ startNote: 48, endNote: 72 });

const CLEFS_IN_PLAY = { 'treble-only': ['treble'], 'bass-only': ['bass'] };

/**
 * The keys the level can ask for, as a keyboard range. Staff prompts are built
 * as the dealer builds them, so a dyad or triad's upper or lower notes are in it.
 */
export function keyboardSpan(level) {
  if (!level) return computeKeyboardRange([60, 72]);
  if (level.vocabulary === 'chords') return CHORD_SPAN;
  if (level.ladder) {
    const { treble, bass } = level.range;
    return computeKeyboardRange(level.staves === 'treble' ? treble : [bass[0], treble[1]]);
  }
  const tier = STAFF_TIERS[level.tier] ?? STAFF_TIERS[0];
  const pitches = (CLEFS_IN_PLAY[level.clefs] ?? ['bass', 'treble']).flatMap((clef) => {
    const pool = tier[clef];
    return pool.flatMap((_, index) => [diatonicStaffShape(index, pool, level.texture, clef === 'treble')].flat());
  });
  return computeKeyboardRange([Math.min(...pitches), Math.max(...pitches)]);
}

const FIRED_MS = 180;
/** How long a step up is said beside the clocks. */
export const STEP_ANNOUNCE_MS = 4000;

/** The small arrow a step-A key wears: which card it plays. */
const KEY_ARROWS = {
  left: IconArrowBigLeftFilled, down: IconArrowBigDownFilled, up: IconArrowBigUpFilled, right: IconArrowBigRightFilled,
};
const keyMark = (Glyph, attrs) => <Glyph className="piano-2048__key-mark" aria-hidden="true" {...attrs} />;
const ARROW_MARKS = Object.fromEntries(Object.entries(KEY_ARROWS).map(([direction, Glyph]) => (
  [direction, { name: keyMark(Glyph, { 'data-direction': direction }) }]
)));
const EXIT_MARK = { name: keyMark(IconDoorExit, { 'data-key-control': 'exit' }) };
const CONFIRM_MARK = { name: keyMark(IconCheck, { 'data-key-control': 'confirm' }) };

/** `m:ss`, or `h:mm:ss` from an hour. */
export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * This game (since New game), today (every piano game), and what is left
 * today. The day's two come from the kiosk's one budget meter; with no meter
 * (off the kiosk) only this game's clock is shown, and a total the server has
 * not reported yet is left out rather than guessed.
 */
/**
 * The reading step, at the row's right end. A step up is said HERE, in the
 * row's own free space beside End game, so it never covers the board, the
 * cards, the clocks or the score.
 */
function StepBadge({ step }) {
  if (!step) return null;
  return (
    <div className={`piano-2048__clock piano-2048__clock--step${step.announce ? ' piano-2048__clock--announce' : ''}`}>
      <span className="piano-2048__clock-value">{step.id}</span>
      <span className="piano-2048__clock-label">{step.announce ? `Up: ${step.label}` : 'Step'}</span>
    </div>
  );
}

function Clocks({ playSeconds, budget }) {
  const items = [{ label: 'Game', value: formatClock(playSeconds) }];
  if (budget && Number.isFinite(budget.todaySeconds)) items.push({ label: 'Today', value: formatClock(budget.todaySeconds) });
  if (budget) {
    items.push(budget.limited === false
      ? { label: 'Left', value: 'No limit', open: true }
      : { label: 'Left', value: formatClock(budget.secondsLeft), low: Boolean(budget.warn) });
  }
  return (
    <div className="piano-2048__clocks">
      {items.map((item) => (
        <div
          key={item.label}
          className={`piano-2048__clock${item.low ? ' piano-2048__clock--low' : ''}${item.open ? ' piano-2048__clock--open' : ''}`}
        >
          <span className="piano-2048__clock-value">{item.value}</span>
          <span className="piano-2048__clock-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

const RESULT_TITLES = { COMPLETE: '2048!', GAME_OVER: 'No moves left', ENDED: 'Game ended' };

function Result({ phase, score, bestTile, moves, onNewGame }) {
  if (!RESULT_TITLES[phase]) return null;
  const won = phase === 'COMPLETE';
  const ended = phase === 'ENDED';
  return (
    <div className="piano-2048-result" role="status" aria-live="polite">
      <div className={`piano-2048-result__card${won ? ' piano-2048-result__card--won' : ''}${ended ? ' piano-2048-result__card--ended' : ''}`}>
        <h2 className="piano-2048-result__title">{RESULT_TITLES[phase]}</h2>
        <div className="piano-2048-result__stats">
          <div className="piano-2048-result__stat">
            <span className="piano-2048-result__value">{score.toLocaleString()}</span>
            <span className="piano-2048-result__label">Score</span>
          </div>
          <div className="piano-2048-result__stat">
            <span className="piano-2048-result__value">{bestTile}</span>
            <span className="piano-2048-result__label">Best tile</span>
          </div>
          <div className="piano-2048-result__stat">
            <span className="piano-2048-result__value">{moves}</span>
            <span className="piano-2048-result__label">Moves</span>
          </div>
        </div>
        {ended ? (
          <>
            <GameButton variant="primary" className="piano-2048-result__new" onClick={onNewGame}>New game</GameButton>
            <p className="piano-2048-result__continue">or press any key</p>
          </>
        ) : <p className="piano-2048-result__continue">Press any key to play again</p>}
      </div>
    </div>
  );
}

/**
 * 2048, played by reading: each direction is a staff or chord tile, and all
 * four are dealt again after every move.
 */
export function Piano2048({
  activeNotes, addressingPolicy = null, onDeactivate, onNoteOn, onNoteOff, keyboard = null, inputPaused = false,
}) {
  const logger = useMemo(
    () => getChildLogger({ component: 'piano-2048', app: 'piano-2048', sessionLog: true }),
    [],
  );
  // A host with no touch input (the office screen) is played from the keys
  // alone: the whole board is drawn, and its outer keys end a game.
  const keysOnly = typeof onNoteOn !== 'function';
  const game = use2048Game({ activeNotes, addressingPolicy, movesAnswerEnd: keysOnly, inputPaused });
  const budget = useContext(GameBudgetContext);

  usePianoRunSession({
    gameId: GAME_ID, phase: game.phase, initialPhase: 'IDLE', score: game.score,
    metrics: { best_tile: game.bestTile, moves: game.moves.length },
    activePhases: ['IDLE', 'PLAYING'], terminalPhases: ['GAME_OVER', 'COMPLETE', 'ENDED'], logger,
  });
  // Opening picks up this player's unfinished game, or starts one.
  useAutoGameLifecycle(game.phase, game.openGame ?? game.startGame, onDeactivate, logger, '2048');
  // A replay is a match boundary, so it goes through the host, as Tetris's
  // does — and so does a new game after ending one early: the same challenge
  // as any other new game, as chess's resign does.
  const playAgain = useMatchRematch(game.startGame);
  const finished = game.phase === 'GAME_OVER' || game.phase === 'COMPLETE' || game.phase === 'ENDED';
  // A chord fires on release, so the keys are already up when a run ends: hold
  // the result long enough to read before a press can start the rematch.
  useAnyKeyToContinue({ enabled: finished, activeNotes, onContinue: playAgain, minimumDelayMs: 1800 });

  // A short light on the tile that moved. From the move itself: a quick tap
  // fires on release and never shows as matched. Only a move made HERE lights
  // anything — a resumed run arrives with its moves already made.
  const [fired, setFired] = useState(null);
  const lastMove = game.moves.at(-1) ?? null;
  const moveCount = game.moves.length;
  const seenMoves = useRef({ runId: game.runId ?? null, count: moveCount });
  const freshMove = seenMoves.current.runId === (game.runId ?? null) && moveCount === seenMoves.current.count + 1;
  if (seenMoves.current.runId !== (game.runId ?? null) || seenMoves.current.count !== moveCount) {
    seenMoves.current = { runId: game.runId ?? null, count: moveCount, fresh: freshMove };
  }
  const flashMove = seenMoves.current.fresh ? lastMove : null;
  useEffect(() => {
    if (!flashMove) return undefined;
    setFired(flashMove);
    const timer = setTimeout(() => setFired(null), FIRED_MS);
    return () => clearTimeout(timer);
  }, [flashMove, moveCount]);

  const levelKey = JSON.stringify(game.level);
  const span = useMemo(() => keyboardSpan(game.level), [levelKey]); // eslint-disable-line react-hooks/exhaustive-deps -- level by content
  const board = resolveBoardRange(keyboard);
  const { startNote, endNote } = keysOnly ? board : span;

  // ─── Ending from the keys (no touch) ──────────────────────────────────
  // The lowest key asks "End this game?"; while it is asked, the highest key
  // confirms. Each only as a lone tap, so the launcher's combo (lowest and
  // highest held together) is never read as either.
  const playing = game.phase === 'PLAYING';
  // Not while the host's launcher is open over the game: those keys are its.
  const keysLive = keysOnly && playing && !inputPaused;
  useSoloKeyTap(activeNotes, board.startNote, () => game.askEnd?.(), keysLive && !game.endAsked);
  useSoloKeyTap(activeNotes, board.endNote, () => game.confirmEnd?.(), keysLive && Boolean(game.endAsked));

  // Marks on the keyboard: at a key-hint step, each card's keys wear its
  // arrow; on a keys-only screen, the outer keys wear exit and (while asked) check.
  const promptsKey = JSON.stringify(game.prompts);
  const keyLabels = useMemo(() => {
    const marks = new Map();
    if (game.level?.keyHints && game.prompts) {
      for (const [direction, prompt] of Object.entries(game.prompts)) {
        for (const note of prompt?.pitches ?? []) marks.set(note, ARROW_MARKS[direction]);
      }
    }
    if (keysOnly && playing) {
      marks.set(board.startNote, EXIT_MARK);
      if (game.endAsked) marks.set(board.endNote, CONFIRM_MARK);
    }
    return marks.size ? marks : null;
  }, [promptsKey, game.level?.keyHints, keysOnly, playing, game.endAsked, board.startNote, board.endNote]); // eslint-disable-line react-hooks/exhaustive-deps -- prompts by content

  // A step up is said once, on the move that made it — never on a resumed run.
  const ladder = game.ladder ?? null;
  const [announced, setAnnounced] = useState(null);
  const climbedHere = ladder?.climbedAt != null && ladder.climbedAt === moveCount && Boolean(flashMove);
  useEffect(() => {
    if (!climbedHere) return undefined;
    setAnnounced(ladder.stepId);
    const timer = setTimeout(() => setAnnounced(null), STEP_ANNOUNCE_MS);
    return () => clearTimeout(timer);
  }, [climbedHere, ladder?.stepId]); // eslint-disable-line react-hooks/exhaustive-deps -- once per climb
  const step = ladder ? {
    id: ladder.stepId,
    label: ladder.label,
    announce: announced === ladder.stepId,
  } : null;

  const gains = useScoreGains(game.runId ?? null, game.score);

  const tile = (slot) => {
    const prompt = game.prompts?.[slot] ?? null;
    return (
      <div key={slot} className="piano-2048__card">
        <ActionStaff
          {...DIRECTION_CHROME[slot]}
          targetPitches={prompt?.kind === 'staff' ? prompt.pitches : []}
          clef={prompt?.kind === 'staff' && prompt.clef !== 'grand' ? prompt.clef : undefined}
          staves={prompt?.staves ?? null}
          symbol={prompt?.kind === 'chord' ? prompt.symbol : undefined}
          matched={game.matched === slot}
          fired={fired === slot}
          activeNotes={activeNotes}
          byPitchClass
          fitWidth
        />
        {/* The neon edge flashes once per move, on the card that made it. */}
        {flashMove === slot ? <span key={moveCount} className="piano-2048__card-flash" aria-hidden="true" /> : null}
      </div>
    );
  };

  return (
    <PianoGameHost
      gameId={GAME_ID}
      phase={game.phase}
      phaseMapping={{ GAME_OVER: 'result', COMPLETE: 'result' }}
      className="piano-2048"
      instrumentClassName="piano-2048__keyboard"
      instrument={{ activeNotes, startNote, endNote, showLabels: true, targetNotes: null, keyLabels, onNoteOn, onNoteOff }}
      overlay={game.endAsked && game.phase === 'PLAYING' ? (
        <End2048Sheet
          score={game.score}
          bestTile={game.bestTile}
          onConfirm={game.confirmEnd}
          onCancel={game.keepPlaying}
          keysOnly={keysOnly}
        />
      ) : (
        <Result phase={game.phase} score={game.score} bestTile={game.bestTile} moves={moveCount} onNewGame={playAgain} />
      )}
    >
      <div className="piano-2048__stats">
        <Clocks playSeconds={game.playSeconds ?? 0} budget={budget} />
        <div className="piano-2048__stat piano-2048__stat--score">
          <span className="piano-2048__stat-value">{game.score.toLocaleString()}</span>
          <span className="piano-2048__stat-label">Score</span>
          {gains.map((g) => (
            <span key={g.id} className="piano-2048__gain" aria-hidden="true">{`+${g.gained.toLocaleString()}`}</span>
          ))}
        </div>
        <div className={`piano-2048__stat piano-2048__stat--best${game.bestTile >= 2 ? ` piano-2048__stat--v${tileStep(game.bestTile)}` : ''}`}>
          <span className="piano-2048__stat-value">{game.bestTile}</span>
          <span className="piano-2048__stat-label">Best tile</span>
        </div>
        <div className="piano-2048__trail">
          <StepBadge step={step} />
          {/* The kiosk's low-time warning, in the row's free space: the host
              leaves it to this game (registry showsGameBudget) so nothing
              covers the score. */}
          {budget?.limited !== false && budget?.warn ? (
            <span className="piano-2048__low" role="status">{Math.ceil(budget.secondsLeft / 60)} min of game time left</span>
          ) : null}
          {/* The way out of a run in progress; it only ever ASKS (End2048Sheet). */}
          {game.phase === 'PLAYING' && game.askEnd && !keysOnly ? (
            <GameButton variant="ghost" className="piano-2048__end" onClick={game.askEnd} disabled={game.endAsked}>
              End game
            </GameButton>
          ) : null}
        </div>
      </div>
      <div className="piano-2048__play-area">
        <div className="piano-2048__tiles piano-2048__tiles--left">
          {tile('left')}
          {tile('right')}
        </div>
        <div className="piano-2048__board-area">
          <Board2048
            runId={game.runId ?? null}
            board={game.board}
            moves={game.moves}
            blocked={game.blocked}
            won={game.phase === 'COMPLETE'}
          />
        </div>
        <div className="piano-2048__tiles piano-2048__tiles--right">
          {tile('up')}
          {tile('down')}
        </div>
      </div>
    </PianoGameHost>
  );
}

export default Piano2048;
