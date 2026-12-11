import { IconCheck, IconMusic } from '@tabler/icons-react';
import { GameButton } from '../game-platform/chrome/index.js';

/**
 * "End this game?" — the confirm step in front of giving a 2048 run up, as
 * chess asks before a resignation (ChessResignSheet). Two full-height buttons,
 * nothing to drag; the board stays in view behind an opaque card (no scrim:
 * translucent layers over the board are the kiosk tablet's frame-cost trap).
 */
export default function End2048Sheet({ score = 0, bestTile = 0, onConfirm, onCancel, keysOnly = false }) {
  return (
    <div className="piano-2048-end">
      <div className="piano-2048-end__card" role="dialog" aria-modal="true" aria-labelledby="piano-2048-end-title">
        <h2 id="piano-2048-end-title" className="piano-2048-end__title">End this game?</h2>
        <p className="piano-2048-end__body">
          {`It stops here, at ${score.toLocaleString()} with a best tile of ${bestTile}. That score is kept.`}
        </p>
        {keysOnly ? (
          // A screen with no touch: the keys answer. The highest key is marked
          // with a check on the keyboard; any card's notes play on.
          <ul className="piano-2048-end__keys">
            <li><IconCheck className="piano-2048-end__key-icon" aria-hidden="true" /> Highest key: end game</li>
            <li><IconMusic className="piano-2048-end__key-icon" aria-hidden="true" /> Play any card: keep playing</li>
          </ul>
        ) : (
          <div className="piano-2048-end__actions">
            <GameButton variant="primary" className="piano-2048-end__yes" onClick={onConfirm}>End game</GameButton>
            <GameButton variant="ghost" className="piano-2048-end__no" onClick={onCancel}>Keep playing</GameButton>
          </div>
        )}
      </div>
    </div>
  );
}
