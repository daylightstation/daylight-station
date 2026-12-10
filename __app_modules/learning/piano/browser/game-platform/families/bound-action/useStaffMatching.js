import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { getChildLogger } from '../../../../../../../frontend/src/lib/logging/singleton.js';
import { recognizeHeldSet as classifyHeldNotes } from '../../../input/recognition.js';

// ─── Constants ──────────────────────────────────────────────────

export const INITIAL_REPEAT_DELAY = 200; // ms before hold-to-repeat kicks in
export const REPEAT_INTERVAL = 100;      // ms between repeated actions

// ─── Pure Functions ─────────────────────────────────────────────

/**
 * Check whether all target pitches for an action are currently active.
 *
 * @param {Map<number, {velocity: number, timestamp: number}>} activeNotes
 * @param {number[]} targetPitches
 * @returns {boolean}
 */
export function isActionMatched(activeNotes, targetPitches) {
  // An empty action remains vacuously matched for the public helper's existing
  // contract. The hook itself skips empty actions before asking.
  if (!targetPitches?.length) return true;
  return classifyHeldNotes(activeNotes, { pitches: targetPitches }, {
    equivalence: 'midi',
    allowExtras: true,
  }) === 'correct';
}

// ─── React Hook ─────────────────────────────────────────────────

/**
 * Watches activeNotes for matches against action targets and fires callbacks.
 * Supports hold-to-repeat: after INITIAL_REPEAT_DELAY, repeats at REPEAT_INTERVAL.
 *
 * @param {Map<number, {velocity: number, timestamp: number}>} activeNotes
 * @param {Object<string, number[]>|null} targets - mapping of action name to target pitches
 * @param {(actionName: string) => void} onAction - callback fired when action triggers
 * @param {boolean} enabled - whether matching is active
 * @param {Object} [options]
 * @param {Set<string>} [options.noRepeat] - actions that fire once per press and
 *   never repeat on hold. Each game names its own.
 * @returns {{ matchedActions: Set<string> }}
 */
export function useStaffMatching(activeNotes, targets, onAction, enabled = true, { noRepeat = new Set() } = {}) {
  const logger = useMemo(() => getChildLogger({ component: 'staff-matching' }), []);
  const [matchedActions, setMatchedActions] = useState(() => new Set());
  const timersRef = useRef({}); // { [action]: { delay: timeoutId, interval: intervalId } }
  const prevTargetsRef = useRef(null);
  const staleActionsRef = useRef(new Set()); // actions that need fresh press after target change

  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const noRepeatRef = useRef(noRepeat);
  noRepeatRef.current = noRepeat;

  const clearActionTimers = useCallback((action) => {
    const entry = timersRef.current[action];
    if (entry) {
      if (entry.delay != null) clearTimeout(entry.delay);
      if (entry.interval != null) clearInterval(entry.interval);
      delete timersRef.current[action];
    }
  }, []);

  useEffect(() => {
    if (!enabled || !targets) {
      // Clear all timers and matched state when disabled
      for (const action of Object.keys(timersRef.current)) {
        clearActionTimers(action);
      }
      setMatchedActions(new Set());
      staleActionsRef.current = new Set();
      prevTargetsRef.current = null;
      return;
    }

    // Detect target change — mark currently-held matches as stale to require fresh press
    if (targets !== prevTargetsRef.current) {
      if (prevTargetsRef.current !== null) {
        const stale = new Set();
        for (const action of Object.keys(targets)) {
          const pitches = targets[action];
          if (pitches && pitches.length > 0 && isActionMatched(activeNotes, pitches)) {
            stale.add(action);
          }
        }
        staleActionsRef.current = stale;
        // Clear all existing timers since targets changed
        for (const action of Object.keys(timersRef.current)) {
          clearActionTimers(action);
        }
      }
      prevTargetsRef.current = targets;
    }

    const nextMatched = new Set();
    const actions = Object.keys(targets);

    for (const action of actions) {
      const pitches = targets[action];
      if (!pitches || pitches.length === 0) continue;

      const matched = isActionMatched(activeNotes, pitches);

      if (matched) {
        nextMatched.add(action);

        // Skip stale actions — notes were held from before target change
        if (staleActionsRef.current.has(action)) {
          continue;
        }

        // If this action wasn't already tracked, fire immediately and start hold timers
        if (!timersRef.current[action]) {
          logger.info('staff.action-fired', { action, pitchCount: pitches.length });
          onActionRef.current(action);

          // One-shot actions should not repeat on hold
          if (noRepeatRef.current.has(action)) {
            timersRef.current[action] = { delay: null, interval: null };
          } else {
            const delayId = setTimeout(() => {
              const intervalId = setInterval(() => {
                onActionRef.current(action);
              }, REPEAT_INTERVAL);

              if (timersRef.current[action]) {
                timersRef.current[action].interval = intervalId;
              }
            }, INITIAL_REPEAT_DELAY);

            timersRef.current[action] = { delay: delayId, interval: null };
          }
        }
      } else {
        // Notes released — clear stale flag so next press fires normally
        staleActionsRef.current.delete(action);

        if (timersRef.current[action]) {
          // Action no longer matched — stop repeat
          logger.info('staff.action-released', { action });
          clearActionTimers(action);
        }
      }
    }

    setMatchedActions(nextMatched);
  }, [activeNotes, targets, enabled, clearActionTimers, logger]);

  // Cleanup all timers on unmount
  useEffect(() => {
    return () => {
      for (const action of Object.keys(timersRef.current)) {
        const entry = timersRef.current[action];
        if (entry) {
          if (entry.delay != null) clearTimeout(entry.delay);
          if (entry.interval != null) clearInterval(entry.interval);
        }
      }
      timersRef.current = {};
    };
  }, []);

  return { matchedActions };
}

export default useStaffMatching;
