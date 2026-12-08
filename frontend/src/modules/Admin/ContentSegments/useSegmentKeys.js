import { useRef } from 'react';
import { useHotkey } from '../../../lib/hooks/useHotkey.js';
import { SEEK_SEC, SEEK_BIG_SEC, isTypingTarget } from '../ContentFilter/useReviewKeys.js';

/**
 * The Content Segments page's keymap, on the review station's conventions (useReviewKeys.js): one
 * capture-phase listener on the document, text entry, open dropdowns and dialogs left alone, a
 * focused button keeps Enter, a focused timing handle keeps ← → Home End.
 *
 * Space play/pause, P play the cut in hand, I / O in / out at the playhead (with nothing in hand:
 * a new segment's marks), Enter add the marked segment, Tab / Shift+Tab (and Page Down / Page Up)
 * the next / previous cut: it goes in hand and plays from just before its in point (owner,
 * 2026-12-07: "make Tab go to the next cut"), ← → seek 1 s (Shift 5 s), Home / End the
 * active handle to the playhead, Shift+Home / Shift+End the active handle to the nearest chapter
 * mark, Delete delete the segment in hand (after a confirm), Esc drop the mark or the hand (in a
 * text field Esc only leaves the field).
 *
 * handlers: togglePlay, playCut, markIn, markOut, commit, seekBy(sec), toPlayhead, snapChapter,
 * remove, nextCut, prevCut, addAtPlayhead (A: split the segment under the playhead, or fill the gap
 * it is in), split (S: the segment in hand at the playhead), check (V: mark it checked by ear), undo /
 * redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y), escape() -> true when it dropped something. Tab leaves this page's
 * focus order to the fields: in a text field or a dialog it moves focus as usual.
 */
export function useSegmentKeys(handlers, { enabled = true } = {}) {
  const ref = useRef(handlers);
  ref.current = handlers;
  useHotkey(null, (e) => {
    if (!enabled) return;
    const h = ref.current;
    // Undo / redo: Ctrl (or Cmd) + Z, with Shift (or Ctrl+Y) to redo. A text field keeps its own.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.isComposing && !e.repeat && /^[zy]$/i.test(e.key)
      && !isTypingTarget(document.activeElement) && !document.activeElement?.closest?.('[role=dialog], [role=menu]')) {
      e.preventDefault(); e.stopPropagation();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) h.redo?.(); else h.undo?.();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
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
    if (key !== 'Escape' && (active?.closest?.('[role=dialog], [role=menu]') || e.target?.closest?.('[role=dialog], [role=menu]'))) return;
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
    if (key === 'Tab') return take(e.shiftKey ? h.prevCut : h.nextCut);
    if (key === 'PageDown') return take(h.nextCut);
    if (key === 'PageUp') return take(h.prevCut);
    if (e.repeat) return;
    if (key === 'Escape') { if (h.escape?.()) take(); return; }
    if (key === 'Enter') return take(h.commit);
    if (key === 'Home' || key === 'End') return take(h.toPlayhead);
    if (key === 'Delete') return take(h.remove);
    if (e.shiftKey) return;
    if (lower === 'p') return take(h.playCut);
    if (lower === 'i') return take(h.markIn);
    if (lower === 'o') return take(h.markOut);
    if (lower === 'a') return take(h.addAtPlayhead);
    if (lower === 's') return take(h.split);
    if (lower === 'v') return take(h.check);
  }, {
    key: () => true, capture: true, allowRepeat: true, allowModifiers: true, preventDefault: false,
    ignoreTypingTargets: false, ignoreDefaultPrevented: false, ignoreModal: false,
  });
}

export default useSegmentKeys;
