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
 * @param {import('react').ReactNode} [children] - extra content inside the icon block
 */
export function ActionStaff({ icon = null, label, targetPitches = [], matched = false, fired = false, disabled = false, activeNotes = null, children = null }) {
  const cls = [
    'action-staff',
    matched && 'action-staff--matched',
    fired && 'action-staff--fired',
    disabled && 'action-staff--disabled',
  ].filter(Boolean).join(' ');

  return (
    <div className={cls}>
      {icon && (
        <div className="action-staff__icon" role="img" aria-label={label}>
          {icon}
          {children}
        </div>
      )}

      <SvgStaffRenderer
        targetPitches={targetPitches}
        activeNotes={activeNotes}
        matched={matched}
      />
    </div>
  );
}
