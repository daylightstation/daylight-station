// useProgramOutbox.js — the planner's outbox (programOutbox.js) wired to the
// agenda client and the page: it flushes with keepalive when the tab is
// hidden or the page goes away, and reports a page left with unsent edits.
import { useEffect, useState } from 'react';
import { createOutbox } from './programOutbox.js';

const UNDO = 'undo';

function isRefusal(error) {
  return Number.isInteger(error?.status) && error.status >= 400 && error.status < 500;
}

function refused(commands, error) {
  return commands.map((command) => ({
    op_id: command.op_id,
    code: error.code || 'refused',
    message: error.message,
  }));
}

function latestRevision(left, right) {
  if (!Number.isInteger(right)) {
    return left;
  }
  if (!Number.isInteger(left)) {
    return right;
  }
  return Math.max(left, right);
}

function merge(total, result) {
  return {
    revision: latestRevision(total.revision, result.revision),
    applied: [...total.applied, ...(result.applied || [])],
    rejected: [...total.rejected, ...(result.rejected || [])],
    overwrote: [...total.overwrote, ...(result.overwrote || [])],
  };
}

/** Runs of ordinary commands go in one request; an undo goes on its own, in order. */
function batches(commands) {
  const runs = [];
  for (const command of commands) {
    const last = runs[runs.length - 1];
    if (command.type !== UNDO && last && last[0].type !== UNDO) {
      last.push(command);
    } else {
      runs.push([command]);
    }
  }
  return runs;
}

/**
 * send(commands) for the outbox. A refusal (4xx) is reported per command so
 * the command leaves the queue; anything else throws, and the outbox retries.
 */
export function programSender(client, seriesId) {
  return async function send(commands, { keepalive = false } = {}) {
    let total = { revision: null, applied: [], rejected: [], overwrote: [] };
    for (const run of batches(commands)) {
      try {
        let response;
        if (run[0].type === UNDO) {
          response = await client.undo(seriesId, run[0].undoes, run[0].op_id, { keepalive });
        } else {
          response = await client.commands(seriesId, run, { keepalive });
        }
        total = merge(total, response.document);
      } catch (error) {
        if (!isRefusal(error)) {
          throw error;
        }
        total = merge(total, { rejected: refused(run, error) });
      }
    }
    return total;
  };
}

/**
 * The outbox for one series, created once per series id.
 * Returns { outbox, state }. `context()` adds programRevision and surface to logs.
 */
export function useProgramOutbox({ seriesId, client, storage, log, context }) {
  const [outbox, setOutbox] = useState(null);
  const [state, setState] = useState(null);

  // One outbox while the series is open; created in an effect so a remount
  // (or a development double mount) gets a live one over the same storage.
  useEffect(() => {
    if (!seriesId) {
      return undefined;
    }
    const created = createOutbox({
      seriesId,
      storage: storage || globalThis.localStorage,
      send: programSender(client, seriesId),
      log,
      context,
    });
    setOutbox(created);
    setState(created.getState());
    const unsubscribe = created.subscribe(setState);
    return () => {
      unsubscribe();
      created.dispose();
    };
    // log and context must be stable (context reads refs); they do not recreate the outbox.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesId, client, storage]);

  useEffect(() => {
    if (!outbox) {
      return undefined;
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        outbox.flush({ keepalive: true });
      }
    };
    const onPageHide = () => {
      const pending = outbox.pendingCommands();
      if (pending.length) {
        log?.warn?.('agenda.editor.abandoned_dirty', {
          seriesId,
          opIds: pending.map((command) => command.op_id),
          count: pending.length,
          ...context?.(),
        });
      }
      outbox.flush({ keepalive: true });
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [outbox, seriesId, log, context]);

  return { outbox, state };
}
