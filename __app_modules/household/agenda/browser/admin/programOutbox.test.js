import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOutbox, outboxKey } from './programOutbox.js';
import { programSender } from './useProgramOutbox.js';

function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function throwingStorage() {
  return {
    getItem: () => null,
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => {},
  };
}

function acknowledge(commands) {
  return { revision: 2, applied: commands.map((command) => command.op_id), rejected: [], overwrote: [] };
}

function recorder() {
  const events = [];
  const log = {
    info: (event, data) => events.push({ event, data }),
    warn: (event, data) => events.push({ event, data }),
  };
  return { events, log, names: () => events.map((entry) => entry.event) };
}

let ids = 0;
const newId = () => {
  ids += 1;
  return `op-${ids}`;
};

beforeEach(() => {
  ids = 0;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const pick = { type: 'set-cell', row: 'row-a', date: '2026-01-11', value: { input: 'src:item/9' } };

describe('the outbox', () => {
  it('writes the queue to storage before enqueue returns, then sends', async () => {
    const storage = memoryStorage();
    const send = vi.fn(async (commands) => acknowledge(commands));
    const outbox = createOutbox({ seriesId: 'series-a', storage, send, newId });
    const command = outbox.enqueue(pick);
    expect(command.op_id).toBe('op-1');
    const stored = JSON.parse(storage.getItem(outboxKey('series-a')));
    expect(stored.map((entry) => entry.command.op_id)).toEqual(['op-1']);
    expect(send).not.toHaveBeenCalled();
    await vi.runOnlyPendingTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual([{ ...pick, op_id: 'op-1' }]);
    expect(JSON.parse(storage.getItem(outboxKey('series-a')))).toEqual([]);
    expect(outbox.getState()).toMatchObject({ status: 'saved', pending: 0 });
  });

  it('waits for typing to settle before sending a typed change', async () => {
    const send = vi.fn(async (commands) => acknowledge(commands));
    const outbox = createOutbox({ seriesId: 'series-a', storage: memoryStorage(), send, newId });
    outbox.enqueue({ type: 'update-row', row: 'row-a', changes: { title: 'A' } }, { typed: true });
    await vi.advanceTimersByTimeAsync(300);
    outbox.enqueue({ type: 'update-row', row: 'row-a', changes: { title: 'AB' } }, { typed: true });
    await vi.advanceTimersByTimeAsync(300);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toHaveLength(2);
  });

  it('a new outbox over the same storage restores the queue and sends it once', async () => {
    const storage = memoryStorage();
    const offline = vi.fn(async () => {
      throw new Error('offline');
    });
    const first = createOutbox({ seriesId: 'series-a', storage, send: offline, newId, now: () => 1000 });
    first.enqueue(pick);
    first.dispose();
    const { events, log, names } = recorder();
    const send = vi.fn(async (commands) => acknowledge(commands));
    const second = createOutbox({ seriesId: 'series-a', storage, send, log, newId, now: () => 5000 });
    expect(second.getState().restored).toEqual({ count: 1, oldestAt: 1000 });
    await vi.runOnlyPendingTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0][0].op_id).toBe('op-1');
    expect(names()).toContain('agenda.editor.draft_restored');
    const restored = events.find((entry) => entry.event === 'agenda.editor.draft_restored');
    expect(restored.data).toMatchObject({ seriesId: 'series-a', count: 1, opIds: ['op-1'] });
  });

  it('keeps the queue when a send fails and retries with backoff', async () => {
    const { log, names } = recorder();
    let fail = true;
    const send = vi.fn(async (commands) => {
      if (fail) {
        throw new Error('Failed to fetch');
      }
      return acknowledge(commands);
    });
    const storage = memoryStorage();
    const outbox = createOutbox({ seriesId: 'series-a', storage, send, log, newId });
    outbox.enqueue(pick);
    await vi.runOnlyPendingTimersAsync();
    expect(outbox.getState()).toMatchObject({ status: 'waiting', pending: 1 });
    expect(names()).toContain('agenda.editor.save_failed');
    await vi.advanceTimersByTimeAsync(999);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    fail = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(outbox.getState()).toMatchObject({ status: 'saved', pending: 0 });
    expect(JSON.parse(storage.getItem(outboxKey('series-a')))).toEqual([]);
  });

  it('a refused change leaves the queue but is kept, named, until dismissed', async () => {
    const send = vi.fn(async (commands) => ({
      revision: 3,
      applied: commands.filter((command) => command.row !== 'row-b').map((command) => command.op_id),
      rejected: commands.filter((command) => command.row === 'row-b')
        .map((command) => ({ op_id: command.op_id, code: 'held_occurrence', message: 'server text' })),
      overwrote: [],
    }));
    const storage = memoryStorage();
    const outbox = createOutbox({ seriesId: 'series-a', storage, send, newId });
    const results = [];
    outbox.onResult((result) => results.push(result));
    outbox.enqueue(pick);
    outbox.enqueue({ ...pick, row: 'row-b' });
    await vi.runOnlyPendingTimersAsync();
    const state = outbox.getState();
    expect(state).toMatchObject({ status: 'saved', pending: 0 });
    expect(state.refused).toHaveLength(1);
    const command = expect.objectContaining({ op_id: 'op-2', row: 'row-b' });
    const refusal = { command, code: 'held_occurrence', at: expect.any(Number) };
    expect(state.refused).toEqual([refusal]);
    expect(results[0].rejected[0].op_id).toBe('op-2');
    // A later save does not hide the refusal.
    outbox.enqueue({ ...pick, row: 'row-c' });
    await vi.runOnlyPendingTimersAsync();
    expect(outbox.getState().refused).toHaveLength(1);
    // It survives a reload, and dismissing clears it.
    const reopened = createOutbox({ seriesId: 'series-a', storage, send, newId });
    expect(reopened.getState().refused).toHaveLength(1);
    reopened.dismiss();
    expect(reopened.getState()).toMatchObject({ status: 'saved', refused: [] });
    expect(createOutbox({ seriesId: 'series-a', storage, send, newId }).getState().refused).toEqual([]);
  });

  it('a refusal does not hide a change waiting behind it, or the need to sign in', async () => {
    let answer = 'refuse';
    const send = vi.fn(async (commands) => {
      if (answer === 'refuse') {
        return { revision: 2, applied: [], rejected: commands.map((command) => ({ op_id: command.op_id, code: 'x' })) };
      }
      throw Object.assign(new Error('Forbidden'), { signIn: true });
    });
    const outbox = createOutbox({ seriesId: 'series-a', storage: memoryStorage(), send, newId });
    outbox.enqueue(pick);
    await vi.runOnlyPendingTimersAsync();
    answer = 'sign in';
    outbox.enqueue({ ...pick, row: 'row-b' });
    await vi.runOnlyPendingTimersAsync();
    expect(outbox.getState()).toMatchObject({ status: 'waiting', signIn: true, pending: 1 });
    expect(outbox.getState().refused).toHaveLength(1);
  });

  it('keeps at most 20 refusals, none older than a week', async () => {
    const storage = memoryStorage();
    const day = 24 * 60 * 60 * 1000;
    const at = Date.parse('2026-12-08T12:00:00Z');
    const stored = (index, age) => ({ command: { op_id: `old-${index}`, type: 'set-cell' }, code: 'x', at: at - age });
    const refusals = [stored(0, 8 * day), ...Array.from({ length: 24 }, (_, index) => stored(index + 1, day))];
    storage.setItem(`${outboxKey('series-a')}.refused`, JSON.stringify(refusals));
    const outbox = createOutbox({ seriesId: 'series-a', storage, send: vi.fn(), now: () => at, newId });
    const kept = outbox.getState().refused.map((entry) => entry.command.op_id);
    expect(kept).toHaveLength(20);
    expect(kept).not.toContain('old-0');
    expect(kept[kept.length - 1]).toBe('old-24');
  });

  it('an undo of a change that was refused is dropped, and later changes still send', async () => {
    let online = false;
    const sentLater = [];
    const client = {
      commands: vi.fn(async (_id, commands) => {
        if (!online) {
          throw new TypeError('Failed to fetch');
        }
        sentLater.push(...commands.map((command) => command.op_id));
        const refused = commands.filter((command) => command.row === 'row-b');
        return {
          document: {
            revision: 4,
            applied: commands.filter((command) => command.row !== 'row-b').map((command) => command.op_id),
            rejected: refused.map((command) => ({ op_id: command.op_id, code: 'held_occurrence' })),
          },
        };
      }),
      undo: vi.fn(async () => {
        throw Object.assign(new Error('Nothing to undo'), { status: 404, code: 'not_found' });
      }),
    };
    const send = programSender(client, 'series-a');
    const outbox = createOutbox({ seriesId: 'series-a', storage: memoryStorage(), send, newId });
    const edit = outbox.enqueue({ ...pick, row: 'row-b' });
    outbox.enqueue({ type: 'undo', undoes: edit.op_id });
    await vi.runOnlyPendingTimersAsync();
    expect(outbox.getState()).toMatchObject({ status: 'waiting', pending: 2 });
    online = true;
    await outbox.retry();
    // The edit is refused; its undo goes with it, unnamed (the change never happened).
    expect(outbox.getState()).toMatchObject({ pending: 0 });
    expect(outbox.getState().refused.map((entry) => entry.command.op_id)).toEqual([edit.op_id]);
    const later = outbox.enqueue({ ...pick, row: 'row-c' });
    await vi.runOnlyPendingTimersAsync();
    expect(sentLater).toContain(later.op_id);
    expect(outbox.getState().pending).toBe(0);
  });

  it('a failure the server may get over keeps the change queued; one needing sign-in says so', async () => {
    let error = Object.assign(new Error('Forbidden'), { signIn: true });
    const send = vi.fn(async (commands) => {
      if (error) {
        throw error;
      }
      return acknowledge(commands);
    });
    const outbox = createOutbox({ seriesId: 'series-a', storage: memoryStorage(), send, newId });
    outbox.enqueue(pick);
    await vi.runOnlyPendingTimersAsync();
    expect(outbox.getState()).toMatchObject({ status: 'waiting', pending: 1, signIn: true, refused: [] });
    error = new Error('Service Unavailable');
    await outbox.retry();
    expect(outbox.getState()).toMatchObject({ status: 'waiting', pending: 1, signIn: false });
    error = null;
    await outbox.retry();
    expect(outbox.getState()).toMatchObject({ status: 'saved', pending: 0, signIn: false });
  });

  it('a duplicate acknowledgement is harmless', async () => {
    const send = vi.fn(async (commands) => ({
      revision: 2,
      applied: [...commands.map((command) => command.op_id), 'op-1', 'op-unknown'],
      rejected: [],
      overwrote: [],
    }));
    const outbox = createOutbox({ seriesId: 'series-a', storage: memoryStorage(), send, newId });
    outbox.enqueue(pick);
    await vi.runOnlyPendingTimersAsync();
    outbox.enqueue({ ...pick, row: 'row-b' });
    await vi.runOnlyPendingTimersAsync();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].map((command) => command.op_id)).toEqual(['op-2']);
    expect(outbox.getState()).toMatchObject({ status: 'saved', pending: 0 });
  });

  it('still sends, at once, when storage throws', async () => {
    const send = vi.fn(async (commands) => acknowledge(commands));
    const outbox = createOutbox({ seriesId: 'series-a', storage: throwingStorage(), send, newId });
    outbox.enqueue({ type: 'update-row', row: 'row-a', changes: { title: 'A' } }, { typed: true });
    expect(outbox.getState().noLocalCopy).toBe(true);
    await vi.runOnlyPendingTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('logs dirty and autosaved with the series, op ids, dates and row', async () => {
    const { events, log } = recorder();
    const send = vi.fn(async (commands) => acknowledge(commands));
    const context = () => ({ programRevision: 7, surface: 'wide' });
    const outbox = createOutbox({ seriesId: 'series-a', storage: memoryStorage(), send, log, newId, context });
    outbox.enqueue(pick);
    await vi.runOnlyPendingTimersAsync();
    const dirty = events.find((entry) => entry.event === 'agenda.editor.dirty');
    expect(dirty.data).toMatchObject({
      seriesId: 'series-a',
      opIds: ['op-1'],
      dates: ['2026-01-11'],
      rowId: 'row-a',
      programRevision: 7,
      surface: 'wide',
    });
    const saved = events.find((entry) => entry.event === 'agenda.editor.autosaved');
    expect(saved.data).toMatchObject({ seriesId: 'series-a', count: 1, opIds: ['op-1'] });
    expect(typeof saved.data.latencyMs).toBe('number');
  });

  it('a keepalive flush sends the queue with keepalive', async () => {
    const send = vi.fn(async (commands) => acknowledge(commands));
    const outbox = createOutbox({ seriesId: 'series-a', storage: memoryStorage(), send, newId });
    outbox.enqueue({ type: 'update-row', row: 'row-a', changes: { title: 'A' } }, { typed: true });
    await outbox.flush({ keepalive: true });
    expect(send).toHaveBeenCalledWith([expect.objectContaining({ op_id: 'op-1' })], { keepalive: true });
  });
});
