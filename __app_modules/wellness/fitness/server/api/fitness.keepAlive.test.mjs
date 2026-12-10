import { describe, it, expect, vi } from 'vitest';
import { keepResponseAlive } from './fitness.mjs';

function fakeRes() {
  const res = { writes: [], status: vi.fn(() => res), type: () => res, write: (c) => res.writes.push(c), end: (c) => res.writes.push(c) };
  return res;
}

describe('keepResponseAlive', () => {
  it('leaves a quick answer’s status alone', () => {
    vi.useFakeTimers();
    const res = fakeRes();
    const alive = keepResponseAlive(res, { everyMs: 1000 });
    expect(alive.target()).toBe(res);
    vi.advanceTimersByTime(5000);
    expect(res.writes).toEqual([]);
    vi.useRealTimers();
  });

  it('keeps a slow one open and still answers in parseable JSON', () => {
    vi.useFakeTimers();
    const res = fakeRes();
    const alive = keepResponseAlive(res, { everyMs: 1000 });
    vi.advanceTimersByTime(2500);
    alive.target().status(422).json({ error: 'enroll-failed', reason: 'unconfirmed' });
    expect(JSON.parse(res.writes.join(''))).toEqual({ success: false, error: 'enroll-failed', reason: 'unconfirmed' });
    vi.useRealTimers();
  });
});
