import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTLE_MS } from '../../../PianoChessGame/chordCursor.js';
import { matchPrompt } from './promptMatcher.js';

/** How long a staff shape must be still, so a forearm's first key is not read alone. */
export const STAFF_SETTLE_MS = 40;

/**
 * Plays an action when its prompt is played.
 *
 * A staff prompt fires once the held keys have equalled it, unchanged, for
 * `STAFF_SETTLE_MS`; a tap let go sooner fires on release. A chord fires when
 * every key is up, read from the fullest shape built (as `chordCursor` does), so
 * a triad on the way to a seventh never fires the triad; while it is held,
 * `matched` previews it once it has been still for the chord settle time.
 *
 * One press is at most one action: after a fire, on enable and on new prompts,
 * nothing is read until all keys have been up.
 *
 * @param {Map<number, unknown>} activeNotes held keys by MIDI note
 * @param {Object<string, object>|null} prompts `dealPrompts` output
 * @param {(slotId: string) => void} onFire
 * @param {boolean} enabled
 * @returns {{ matched: string|null }}
 */
export function usePromptBindings(activeNotes, prompts, onFire, enabled) {
  const held = [...(activeNotes?.keys() ?? [])].sort((a, b) => a - b);
  const heldKey = held.join(',');
  // By content, so a caller rebuilding the same deal each render disarms nothing.
  const dealKey = enabled && prompts ? JSON.stringify(prompts) : null;

  const [matched, setMatched] = useState(null);
  const press = useRef({ dealKey: null, heldKey: '', held: [], intent: [], armed: false });
  const latest = useRef({ prompts, onFire });
  latest.current = { prompts, onFire };

  useEffect(() => {
    const last = press.current;
    if (last.dealKey === dealKey && last.heldKey === heldKey) return;
    const notes = heldKey ? heldKey.split(',').map(Number) : [];
    const next = { ...last, dealKey, heldKey, held: notes };
    press.current = next;
    setMatched(null);

    if (dealKey === null || last.dealKey !== dealKey) {
      next.intent = [];
      next.armed = dealKey !== null && !notes.length;
      return;
    }

    // Still armed at release: a chord, or a staff tap shorter than its settle.
    if (!notes.length) {
      const slot = last.armed ? matchPrompt(last.intent, latest.current.prompts) : null;
      next.intent = [];
      next.armed = true;
      if (slot !== null) latest.current.onFire(slot);
      return;
    }

    // Fewer keys than a moment ago is fingers lifting, not a new shape; an
    // addition or a same-size correction replaces the shape.
    if (!last.armed || notes.length < last.held.length) return;
    next.intent = notes;
  }, [heldKey, dealKey]);

  // The cleanup drops a pending fire or preview on any key change, new prompts,
  // disable and unmount.

  useEffect(() => {
    const { armed, held: notes, intent } = press.current;
    // The tail of a release is not a smaller shape to read.
    if (!armed || !notes.length || notes.length < intent.length) return undefined;
    const slot = matchPrompt(notes, latest.current.prompts);
    if (slot === null) return undefined;
    const staff = latest.current.prompts[slot].kind === 'staff';
    const timer = setTimeout(() => {
      setMatched(slot);
      if (!staff) return;
      press.current.armed = false;
      latest.current.onFire(slot);
    }, staff ? STAFF_SETTLE_MS : DEFAULT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [heldKey, dealKey]);

  return { matched };
}

export default usePromptBindings;
