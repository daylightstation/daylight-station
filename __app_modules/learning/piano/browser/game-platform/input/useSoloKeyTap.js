import { useEffect, useRef } from 'react';

/**
 * A key used as a button: it fires when `note` is let go after being the ONLY
 * key down for the whole press.
 *
 * Decided on release, because a press cannot tell yet what it is part of: the
 * launcher's combo is the lowest and highest keys together, struck a few
 * milliseconds apart in either order, so the first of the two looks exactly
 * like a lone press until its partner lands. Any other key down at any moment
 * of the press — the partner, a chord, a resting finger — makes it not a tap.
 *
 * @param {Map<number, unknown>} activeNotes held keys
 * @param {number} note
 * @param {() => void} onTap
 * @param {boolean} [enabled]
 */
export function useSoloKeyTap(activeNotes, note, onTap, enabled = true) {
  const press = useRef({ down: false, clean: false });
  const latest = useRef(onTap);
  latest.current = onTap;
  const held = [...(activeNotes?.keys() ?? [])];
  const heldKey = held.sort((a, b) => a - b).join(',');

  useEffect(() => {
    const notes = heldKey ? heldKey.split(',').map(Number) : [];
    const state = press.current;
    // Off is not a release: a press that spans being switched off (the
    // launcher opening over the game) is spoiled, and a key still down when
    // it comes back on needs a fresh press.
    if (!enabled) {
      press.current = { down: notes.includes(note), clean: false };
      return;
    }
    if (notes.includes(note)) {
      if (!state.down) press.current = { down: true, clean: notes.length === 1 };
      else if (notes.length > 1) state.clean = false;
      return;
    }
    if (!state.down) return;
    const tapped = state.clean && notes.length === 0;
    press.current = { down: false, clean: false };
    if (tapped) latest.current?.();
  }, [heldKey, note, enabled]);
}

export default useSoloKeyTap;
