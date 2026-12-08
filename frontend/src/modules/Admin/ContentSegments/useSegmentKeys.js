import { useRef } from 'react';
import { useHotkey } from '../../../lib/hooks/useHotkey.js';
import { SEEK_SEC, SEEK_BIG_SEC, isTypingTarget } from '../ContentFilter/useReviewKeys.js';

/**
 * The Content Segments page's keymap, on the review station's conventions (useReviewKeys.js): one
 * capture-phase listener on the document, text entry, open dropdowns and dialogs left alone, a
 * focused button keeps Enter, a focused timing handle keeps ← → Home End.
 *
 * Space play/pause, P play the cut in hand, I / O in / out at the playhead (with nothing in hand:
 * a new segment's marks), Enter add the marked segment, ← → seek 1 s (Shift 5 s), Home / End the
 * active handle to the playhead, Shift+Home / Shift+End the active handle to the nearest chapter
 * mark, Delete delete the segment in hand (after a confirm), Esc drop the mark or the hand (in a
 * text field Esc only leaves the field).
 *
 * handlers: togglePlay, playCut, markIn, markOut, commit, seekBy(sec), toPlayhead, snapChapter,
 * remove, escape() -> true when it dropped something.
 */
export function useSegmentKeys(handlers, { enabled = true } = {}) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useHotkey(null, (e) => {
    if (!enabled) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const h = ref.current;
    const { key } = e;
    const codeLetter = /^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : null;
    const lower = codeLetter || (key.length === 1 ? key.toLowerCase() : key);
    const active = document.activeElement;
    if (active?.getAttribute?.('aria-haspopup') === 'listbox' && active.getAttribute('aria-expanded') === 'true') return;
    if (isTypingTarget(active)) {
      // Esc in a text field leaves the field, and keeps the segment in hand.
      if (key === 'Escape' && !e.repeat) { e.preventDefault(); e.stopPropagation(); active.blur?.(); }
      return;
    }
    if (key !== 'Escape' && (active?.closest?.('[role=dialog]') || e.target?.closest?.('[role=dialog]'))) return;
    const take = (fn) => { e.preventDefault(); e.stopPropagation(); fn?.(); };
    // Shift+Home / End beat a focused handle (whose own Home / End go to the playhead).
    if ((key === 'Home' || key === 'End') && e.shiftKey) return take(h.snapChapter);
    if (active?.getAttribute?.('role') === 'slider' && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    if (key === ' ') {
      if (e.repeat) return take();
      if (active?.tagName === 'BUTTON' || active?.getAttribute?.('role') === 'button') active.blur?.();
      return take(h.togglePlay);
    }
    if (key === 'Enter' && (active?.tagName === 'BUTTON' || active?.tagName === 'A' || active?.getAttribute?.('role') === 'button')) return;
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      const by = (e.shiftKey ? SEEK_BIG_SEC : SEEK_SEC) * (key === 'ArrowLeft' ? -1 : 1);
      return take(() => h.seekBy?.(by));
    }
    if (e.repeat) return;
    if (key === 'Escape') { if (h.escape?.()) take(); return; }
    if (key === 'Enter') return take(h.commit);
    if (key === 'Home' || key === 'End') return take(h.toPlayhead);
    if (key === 'Delete') return take(h.remove);
    if (e.shiftKey) return;
    if (lower === 'p') return take(h.playCut);
    if (lower === 'i') return take(h.markIn);
    if (lower === 'o') return take(h.markOut);
  }, {
    key: () => true, capture: true, allowRepeat: true, preventDefault: false,
    ignoreTypingTargets: false, ignoreDefaultPrevented: false, ignoreModal: false,
  });
}

export default useSegmentKeys;
