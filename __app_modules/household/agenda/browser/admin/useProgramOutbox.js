// useProgramOutbox.js — the planner's outbox (programOutbox.js) wired to the
// agenda client and the page: it flushes with keepalive when the tab is
// hidden or the page goes away, and reports a page left with unsent edits.
import { useEffect, useState } from 'react';
import { createOutbox } from './programOutbox.js';

const UNDO = 'undo';

const REFUSAL_STATUSES = new Set([409, 410, 422]);
const SIGN_IN_STATUSES = new Set([401, 403]);

/**
 * The server will never take this command:
 * - 404 not_found: nothing there, such as an undo of a change it never applied
 *   (any other 404, a missing route say, may pass later);
 * - 409, 410, 422: a conflict, a gone resource, an unprocessable change;
 * - 400 with an invalid_* code: the command itself is invalid.
 * Anything else (sign-in, timeout, rate limit, 5xx, the network) may pass on
 * a later try.
 */
function isRefusal(error) {
  if (REFUSAL_STATUSES.has(error?.status)) {
    return true;
  }
  if (error?.status === 404) {
    return error.code === 'not_found';
  }
  return error?.status === 400 && String(error.code || '').startsWith('invalid_');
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
 * send(commands) for the outbox. A refusal is reported per command so the
 * command leaves the queue; anything else throws, and the outbox keeps the
 * batch and tries again (a 401/403 throws marked `signIn`).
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
          if (SIGN_IN_STATUSES.has(error?.status)) {
            error.signIn = true;
          }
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
      // A batch already in flight may go again here, and the stored queue goes
      // again on the next visit. That is safe: the server keeps each op id it
      // has applied (AgendaProgramService) and answers a repeat as applied, or
      // as too old once it has forgotten it, and never applies it twice.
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
