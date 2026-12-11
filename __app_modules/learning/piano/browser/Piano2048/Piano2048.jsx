import { useEffect, useMemo, useState } from 'react';
import { IconArrowBigDownFilled, IconArrowBigLeftFilled, IconArrowBigRightFilled, IconArrowBigUpFilled } from '@tabler/icons-react';
import { getChildLogger } from '../../../../../frontend/src/lib/logging/singleton.js';
import PianoGameHost from '../game-platform/host/PianoGameHost.jsx';
import { ActionStaff } from '../game-platform/families/bound-action/ActionStaff.jsx';
import { diatonicStaffShape } from '../game-platform/addressing/buildScheme.js';
import { STAFF_TIERS } from '../game-platform/addressing/dimensions.js';
import { useAnyKeyToContinue } from '../game-platform/input/useAnyKeyToContinue.js';
import { useMatchRematch } from '../game-platform/host/useMatchRematch.js';
import { usePianoRunSession } from '../game-platform/runtime/usePianoRunSession.js';
import { useAutoGameLifecycle } from '../useAutoGameLifecycle.js';
import { computeKeyboardRange } from '../noteUtils.js';
import { GAME_ID, use2048Game } from './use2048Game.js';
import { Board2048, tileStep, useScoreGains } from './Board2048.jsx';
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
  const tier = STAFF_TIERS[level.tier] ?? STAFF_TIERS[0];
  const pitches = (CLEFS_IN_PLAY[level.clefs] ?? ['bass', 'treble']).flatMap((clef) => {
    const pool = tier[clef];
    return pool.flatMap((_, index) => [diatonicStaffShape(index, pool, level.texture, clef === 'treble')].flat());
  });
  return computeKeyboardRange([Math.min(...pitches), Math.max(...pitches)]);
}

const FIRED_MS = 180;

function Result({ phase, score, bestTile, moves }) {
  if (phase !== 'COMPLETE' && phase !== 'GAME_OVER') return null;
  const won = phase === 'COMPLETE';
  return (
    <div className="piano-2048-result" role="status" aria-live="polite">
      <div className={`piano-2048-result__card${won ? ' piano-2048-result__card--won' : ''}`}>
        <h2 className="piano-2048-result__title">{won ? '2048!' : 'No moves left'}</h2>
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
        <p className="piano-2048-result__continue">Press any key to play again</p>
      </div>
    </div>
  );
}

/**
 * 2048, played by reading: each direction is a staff or chord tile, and all
 * four are dealt again after every move.
 */
export function Piano2048({ activeNotes, addressingPolicy = null, onDeactivate, onNoteOn, onNoteOff }) {
  const logger = useMemo(
    () => getChildLogger({ component: 'piano-2048', app: 'piano-2048', sessionLog: true }),
    [],
  );
  const game = use2048Game({ activeNotes, addressingPolicy });

  usePianoRunSession({
    gameId: GAME_ID, phase: game.phase, initialPhase: 'IDLE', score: game.score,
    metrics: { best_tile: game.bestTile, moves: game.moves.length },
    activePhases: ['IDLE', 'PLAYING'], terminalPhases: ['GAME_OVER', 'COMPLETE'], logger,
  });
  useAutoGameLifecycle(game.phase, game.startGame, onDeactivate, logger, '2048');
  // A replay is a match boundary, so it goes through the host, as Tetris's does.
  const playAgain = useMatchRematch(game.startGame);
  const finished = game.phase === 'GAME_OVER' || game.phase === 'COMPLETE';
  // A chord fires on release, so the keys are already up when a run ends: hold
  // the result long enough to read before a press can start the rematch.
  useAnyKeyToContinue({ enabled: finished, activeNotes, onContinue: playAgain, minimumDelayMs: 1800 });

  // A short light on the tile that moved. From the move itself: a quick tap
  // fires on release and never shows as matched.
  const [fired, setFired] = useState(null);
  const lastMove = game.moves.at(-1) ?? null;
  const moveCount = game.moves.length;
  useEffect(() => {
    if (!lastMove) return undefined;
    setFired(lastMove);
    const timer = setTimeout(() => setFired(null), FIRED_MS);
    return () => clearTimeout(timer);
  }, [lastMove, moveCount]);

  const levelKey = JSON.stringify(game.level);
  const { startNote, endNote } = useMemo(() => keyboardSpan(game.level), [levelKey]); // eslint-disable-line react-hooks/exhaustive-deps -- level by content

  const gains = useScoreGains(game.runId ?? null, game.score);

  const tile = (slot) => {
    const prompt = game.prompts?.[slot] ?? null;
    return (
      <div key={slot} className="piano-2048__card">
        <ActionStaff
          {...DIRECTION_CHROME[slot]}
          targetPitches={prompt?.kind === 'staff' ? prompt.pitches : []}
          clef={prompt?.kind === 'staff' ? prompt.clef : undefined}
          symbol={prompt?.kind === 'chord' ? prompt.symbol : undefined}
          matched={game.matched === slot}
          fired={fired === slot}
          activeNotes={activeNotes}
        />
        {/* The neon edge flashes once per move, on the card that made it. */}
        {lastMove === slot ? <span key={moveCount} className="piano-2048__card-flash" aria-hidden="true" /> : null}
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
      instrument={{ activeNotes, startNote, endNote, showLabels: true, targetNotes: null, onNoteOn, onNoteOff }}
      overlay={<Result phase={game.phase} score={game.score} bestTile={game.bestTile} moves={moveCount} />}
    >
      <div className="piano-2048__stats">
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
      </div>
      <div className="piano-2048__play-area">
        <div className="piano-2048__tiles piano-2048__tiles--left">
          {tile('left')}
          {tile('down')}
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
          {tile('right')}
        </div>
      </div>
    </PianoGameHost>
  );
}

export default Piano2048;
