import { useLayoutEffect, useRef, useState } from "react";
import { SvgStaffRenderer } from "../../../../../../../__capabilities/music-notation/browser/renderers/SvgStaffRenderer.jsx";
import "../../../../../../../__capabilities/music-notation/browser/action-style.mjs";

// Staff rendering (clef/notehead/stem/ledger math) now lives in the shared
// MusicNotation framework's SvgStaffRenderer; ActionStaff keeps the action-icon
// chrome + matched/fired state and delegates the staff itself.

/**
 * Renders a single action staff with clef, target notes, and action icon.
 * The staff itself (clef/notes/ghosts) is delegated to the shared
 * MusicNotation SvgStaffRenderer. The game supplies its own icon and label.
 *
 * @param {import('react').ReactNode} [icon] - action icon; no icon block without it
 * @param {string} [label] - accessible name of the icon
 * @param {number[]} targetPitches - MIDI notes to display on staff
 * @param {boolean} matched - Whether the player is currently matching this staff
 * @param {boolean} fired - Brief pulse when action fires
 * @param {'treble'|'bass'} [clef] - draw on this clef; omit to take it from the notes
 * @param {string} [symbol] - chord symbol shown instead of the staff
 * @param {Array<{ clef: 'treble'|'bass', pitches: number[] }>} [staves] - a card read
 *   with both hands: one staff per part, treble over bass (reading-ladder steps 7–10)
 * @param {import('react').ReactNode} [children] - extra content inside the icon block
 */
const heldOn = (activeNotes, clef) => {
  if (!activeNotes) return null;
  const keys = activeNotes instanceof Map || activeNotes instanceof Set ? [...activeNotes.keys()] : [...activeNotes];
  return keys.filter((note) => (clef === 'treble' ? note >= 60 : note < 60));
};

/**
 * The staff area's width / height, for a game whose cards are wider than the
 * classic staff box: the staff is then drawn that wide (clef on the left edge,
 * chord centred beside it) instead of floating in the middle. Undefined until
 * measured, and wherever ResizeObserver is missing, so the classic box stands.
 */
function useStaffAspect(rootRef, enabled, shape) {
  const [aspect, setAspect] = useState(undefined);
  useLayoutEffect(() => {
    if (!enabled || typeof ResizeObserver === 'undefined') return undefined;
    const area = rootRef.current?.querySelector('.action-staff__staff-area');
    if (!area) return undefined;
    const read = () => {
      const { width, height } = area.getBoundingClientRect();
      if (width > 0 && height > 0) setAspect(Math.round(Math.min(3, Math.max(0.9, width / height)) * 100) / 100);
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(area);
    return () => observer.disconnect();
  // `shape` (single / grand / chord symbol) swaps the staff area for a new element: observe that one.
  }, [enabled, rootRef, shape]);
  return aspect;
}

export function ActionStaff({ icon = null, label, targetPitches = [], matched = false, fired = false, disabled = false, activeNotes = null, children = null, clef, symbol, staves = null, byPitchClass = false, fitWidth = false }) {
  const rootRef = useRef(null);
  const shape = symbol ? 'symbol' : Array.isArray(staves) && staves.length ? `grand:${staves.length}` : 'single';
  const aspect = useStaffAspect(rootRef, fitWidth, shape);
  const cls = [
    'action-staff',
    matched && 'action-staff--matched',
    fired && 'action-staff--fired',
    disabled && 'action-staff--disabled',
  ].filter(Boolean).join(' ');

  return (
    <div className={cls} ref={rootRef}>
      {icon && (
        <div className="action-staff__icon" role="img" aria-label={label}>
          {icon}
          {children}
        </div>
      )}

      {symbol ? (
        <div className="action-staff__chord">{symbol}</div>
      ) : Array.isArray(staves) && staves.length ? (
        <div className="action-staff__grand">
          {staves.map((part) => (
            <SvgStaffRenderer
              key={part.clef}
              targetPitches={part.pitches}
              activeNotes={heldOn(activeNotes, part.clef)}
              hitNotes={byPitchClass ? activeNotes : undefined}
              matched={matched}
              byPitchClass={byPitchClass}
              aspect={aspect}
              clef={part.clef}
            />
          ))}
        </div>
      ) : (
        <SvgStaffRenderer
          targetPitches={targetPitches}
          activeNotes={activeNotes}
          matched={matched}
          byPitchClass={byPitchClass}
          aspect={aspect}
          clef={clef}
        />
      )}
    </div>
  );
}
