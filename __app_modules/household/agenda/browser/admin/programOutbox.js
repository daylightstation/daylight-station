// programOutbox.js — the planner's durable outbox. Every edit is a small
// command; it is written to local storage before anything else happens, sent
// at once (600 ms after the last keystroke for typed text), and leaves the
// queue only when the server has acknowledged or refused its op id. A tab
// discard, a reload or a closed lid therefore never loses an edit: the next
// outbox over the same storage sends what is left.

const BACKOFF_MS = [1000, 2000, 5000, 15000];
const TYPED_DELAY_MS = 600;

const silentLog = { info() {}, warn() {} };

export function outboxKey(seriesId) {
  return `agenda.outbox.${seriesId}`;
}

function refusedKey(seriesId) {
  return `agenda.outbox.${seriesId}.refused`;
}

// Refusals kept for the person to read: the newest 20, for a week at most.
const REFUSALS_KEPT = 20;
const REFUSAL_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

function keptRefusals(refused, at) {
  const recent = refused.filter((entry) => !(at - (entry.at ?? at) > REFUSAL_KEPT_MS));
  return recent.slice(-REFUSALS_KEPT);
}

function readRefused(storage, key, at) {
  try {
    const parsed = JSON.parse(storage?.getItem(key) || '[]');
    const entries = Array.isArray(parsed) ? parsed.filter((entry) => entry?.command?.op_id) : [];
    return keptRefusals(entries, at);
  } catch {
    return [];
  }
}

function defaultId() {
  return globalThis.crypto.randomUUID();
}

function readQueue(storage, key) {
  try {
    const parsed = JSON.parse(storage?.getItem(key) || '[]');
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((entry) => entry?.command?.op_id);
  } catch {
    return [];
  }
}

function datesOf(commands) {
  const dates = commands.map((command) => command.date).filter(Boolean);
  return [...new Set(dates)];
}

function rowOf(commands) {
  const rows = [...new Set(commands.map((command) => command.row ?? command.rowId).filter(Boolean))];
  if (rows.length === 1) {
    return rows[0];
  }
  return null;
}

/**
 * The queue without undos of refused changes (and undos of those undos): the
 * change they would undo never happened, so they are dropped unnamed. An
 * undo left queued would fail for good and hold every later change behind it.
 */
function withoutUndosOf(queue, refusedIds) {
  const gone = new Set(refusedIds);
  let kept = queue;
  let dropped = true;
  while (dropped) {
    const next = kept.filter((entry) => !(entry.command.type === 'undo' && gone.has(entry.command.undoes)));
    dropped = next.length !== kept.length;
    for (const entry of kept) {
      if (!next.includes(entry)) {
        gone.add(entry.command.op_id);
      }
    }
    kept = next;
  }
  return kept;
}

function backoffFor(attempt) {
  const index = Math.min(attempt, BACKOFF_MS.length) - 1;
  return BACKOFF_MS[Math.max(index, 0)];
}

/**
 * createOutbox({ seriesId, storage, send, now, log, newId, context })
 * - send(commands, { keepalive }) resolves to { revision, applied, rejected, overwrote };
 *   throwing means "not delivered, try again later".
 * - onResult listeners get that answer, the commands sent, and `dropped`: op
 *   ids of queued undos dropped because the change they undo was refused.
 * - context() adds fields to every log line ({ programRevision, surface }).
 */
export function createOutbox({
  seriesId,
  storage,
  send,
  now = () => Date.now(),
  log = silentLog,
  newId = defaultId,
  context = () => ({}),
}) {
  const key = outboxKey(seriesId);
  const refusalsKey = refusedKey(seriesId);
  let queue = readQueue(storage, key);
  let refused = readRefused(storage, refusalsKey, now());
  let state = {
    status: 'saved',
    pending: queue.length,
    savedAt: null,
    refused,
    signIn: false,
    noLocalCopy: false,
  };
  let timer = null;
  let inFlight = null;
  let again = false;
  let attempts = 0;
  let disposed = false;
  const stateListeners = new Set();
  const resultListeners = new Set();

  function fields(commands) {
    return {
      seriesId,
      opIds: commands.map((command) => command.op_id),
      dates: datesOf(commands),
      rowId: rowOf(commands),
      ...context(),
    };
  }

  // `status` is the queue's own (saved, saving, waiting); `refused` lists the
  // refusals not yet dismissed, which the header shows beside it.
  function setState(changes) {
    state = { ...state, ...changes, pending: queue.length, refused };
    for (const listener of stateListeners) {
      listener(state);
    }
  }

  function persist() {
    try {
      storage.setItem(key, JSON.stringify(queue));
      storage.setItem(refusalsKey, JSON.stringify(refused));
      return true;
    } catch {
      setState({ noLocalCopy: true });
      return false;
    }
  }

  function schedule(delay) {
    if (disposed) {
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, delay);
  }

  function enqueue(command, { typed = false } = {}) {
    const queued = { ...command, op_id: command.op_id || newId() };
    queue = [...queue, { command: queued, queuedAt: now() }];
    const stored = persist();
    log.info('agenda.editor.dirty', { ...fields([queued]), pending: queue.length });
    setState({ status: 'saving' });
    const waitForTyping = typed && stored;
    schedule(waitForTyping ? TYPED_DELAY_MS : 0);
    return queued;
  }

  function settle(result, sent, startedAt) {
    const applied = new Set(result?.applied || []);
    const rejected = result?.rejected || [];
    const done = new Set([...applied, ...rejected.map((entry) => entry.op_id)]);
    const refusedIds = new Set(refused.map((entry) => entry.command.op_id));
    for (const entry of rejected) {
      const command = sent.find((candidate) => candidate.op_id === entry.op_id);
      // An undo of a refused change has nothing to undo: it goes unnamed.
      const undoesRefused = command?.type === 'undo' && refusedIds.has(command.undoes);
      if (command && !undoesRefused) {
        refused = keptRefusals([...refused, { command, code: entry.code || 'refused', at: now() }], now());
      }
      refusedIds.add(entry.op_id);
    }
    const remaining = queue.filter((entry) => !done.has(entry.command.op_id));
    queue = withoutUndosOf(remaining, refusedIds);
    const dropped = remaining.filter((entry) => !queue.includes(entry)).map((entry) => entry.command.op_id);
    persist();
    const acknowledged = sent.filter((command) => applied.has(command.op_id));
    log.info('agenda.editor.autosaved', {
      ...fields(acknowledged),
      count: acknowledged.length,
      latencyMs: now() - startedAt,
      programRevision: result?.revision ?? context().programRevision,
    });
    attempts = 0;
    if (queue.length) {
      setState({ status: 'saving', signIn: false });
    } else {
      setState({ status: 'saved', savedAt: now(), signIn: false });
    }
    for (const listener of resultListeners) {
      listener({ ...result, rejected, dropped, sent });
    }
  }

  function failed(error, sent) {
    attempts += 1;
    log.warn('agenda.editor.save_failed', {
      ...fields(sent),
      reason: error?.message || 'unknown',
      retry: attempts,
    });
    setState({ status: 'waiting', signIn: Boolean(error?.signIn) });
    schedule(backoffFor(attempts));
  }

  async function sendKeepalive() {
    const sent = queue.map((entry) => entry.command);
    const startedAt = now();
    try {
      settle(await send(sent, { keepalive: true }), sent, startedAt);
    } catch {
      // The page is going away; the stored queue sends on the next visit.
    }
  }

  async function sendQueue() {
    const sent = queue.map((entry) => entry.command);
    const startedAt = now();
    setState({ status: 'saving' });
    try {
      const result = await send(sent, { keepalive: false });
      settle(result, sent, startedAt);
    } catch (error) {
      failed(error, sent);
      return;
    }
    const unanswered = queue.some((entry) => sent.includes(entry.command));
    if (unanswered) {
      attempts += 1;
      schedule(backoffFor(attempts));
    }
  }

  function flush({ keepalive = false } = {}) {
    if (!queue.length) {
      return Promise.resolve();
    }
    if (keepalive) {
      return sendKeepalive();
    }
    if (inFlight) {
      again = true;
      return inFlight;
    }
    clearTimeout(timer);
    timer = null;
    inFlight = sendQueue().finally(() => {
      inFlight = null;
      if (again && !disposed) {
        again = false;
        flush();
      }
    });
    return inFlight;
  }

  /** Send now what is waiting after a failure that may pass. Refused changes are never resent. */
  function retry() {
    attempts = 0;
    return flush();
  }

  /** The person has read the refusals: forget them. */
  function dismiss() {
    refused = [];
    persist();
    setState({});
  }

  function restore() {
    if (!queue.length) {
      state = { ...state, restored: null };
      return;
    }
    const commands = queue.map((entry) => entry.command);
    const oldestAt = Math.min(...queue.map((entry) => entry.queuedAt ?? now()));
    state = { ...state, restored: { count: queue.length, oldestAt } };
    log.info('agenda.editor.draft_restored', { ...fields(commands), count: queue.length, oldestAt });
    schedule(0);
  }

  restore();

  return {
    enqueue,
    flush,
    retry,
    dismiss,
    getState: () => state,
    pendingCommands: () => queue.map((entry) => entry.command),
    subscribe(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    onResult(listener) {
      resultListeners.add(listener);
      return () => resultListeners.delete(listener);
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      stateListeners.clear();
      resultListeners.clear();
    },
  };
}
