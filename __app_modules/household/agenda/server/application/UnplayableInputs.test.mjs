import { describe, it, expect, vi } from 'vitest';
import { UnplayableInputs } from './UnplayableInputs.mjs';

function answers(states) {
  return { canPlay: vi.fn(async (input) => ({ state: states[input] ?? 'unknown', sourceId: 'src' })) };
}

/** The scheduler's after(ms, task) => cancel, as composition passes it. */
const after = (ms, task) => { const t = setTimeout(task, ms); return () => clearTimeout(t); };

describe('UnplayableInputs', () => {
  it('finds the inputs a source answered missing; unknown is not a finding', async () => {
    const playability = answers({ 'src:gone': 'missing', 'src:here': 'playable', 'src:down': 'unknown' });
    const unplayable = new UnplayableInputs({ playability, clock: () => 0, after });
    const found = await unplayable.find(['src:gone', 'src:here', 'src:down', 'src:gone']);
    expect([...found]).toEqual(['src:gone']);
    expect(playability.canPlay).toHaveBeenCalledTimes(3);
  });

  it('asks a source again only after its answer is ten minutes old', async () => {
    let at = 0;
    const playability = answers({ 'src:gone': 'missing' });
    const unplayable = new UnplayableInputs({ playability, clock: () => at, after });
    await unplayable.find(['src:gone']);
    at = 9 * 60 * 1000;
    await unplayable.find(['src:gone']);
    expect(playability.canPlay).toHaveBeenCalledTimes(1);
    at = 10 * 60 * 1000 + 1;
    await unplayable.find(['src:gone']);
    expect(playability.canPlay).toHaveBeenCalledTimes(2);
  });

  it('a failing check is unknown, never a finding, and never fails the read', async () => {
    const playability = { canPlay: vi.fn(async () => { throw new Error('boom'); }) };
    const unplayable = new UnplayableInputs({ playability, clock: () => 0, after });
    expect([...(await unplayable.find(['src:x']))]).toEqual([]);
  });

  it('a read on a dead source has one deadline for all its checks, and aborts them', async () => {
    const signals = [];
    const playability = {
      canPlay: vi.fn((input, { signal } = {}) => {
        signals.push(signal);
        return new Promise(() => {});
      }),
    };
    const unplayable = new UnplayableInputs({ playability, clock: () => 0, timeoutMs: 100, after });
    const inputs = Array.from({ length: 40 }, (_, index) => `src:${index}`);
    const started = Date.now();
    expect([...(await unplayable.find(inputs))]).toEqual([]);
    expect(Date.now() - started).toBeLessThan(400);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
  });

  it('an unanswered check is kept as unknown for a minute, then asked again', async () => {
    let at = 0;
    let hang = true;
    const playability = {
      canPlay: vi.fn(async () => (hang ? new Promise(() => {}) : { state: 'missing' })),
    };
    const unplayable = new UnplayableInputs({ playability, clock: () => at, timeoutMs: 20, after });
    const inputs = Array.from({ length: 40 }, (_, index) => `src:${index}`);
    await unplayable.find(inputs);
    const calls = playability.canPlay.mock.calls.length;
    at = 59 * 1000;
    hang = false;
    expect([...(await unplayable.find(inputs))]).toEqual([]);
    expect(playability.canPlay).toHaveBeenCalledTimes(calls);
    at = 61 * 1000;
    expect([...(await unplayable.find(['src:0']))]).toEqual(['src:0']);
  });

  it('concurrent reads share a check that is under way', async () => {
    let answer;
    const playability = { canPlay: vi.fn(() => new Promise((resolve) => { answer = resolve; })) };
    const unplayable = new UnplayableInputs({ playability, clock: () => 0, after });
    const first = unplayable.find(['src:gone']);
    const second = unplayable.find(['src:gone']);
    await Promise.resolve();
    answer({ state: 'missing' });
    expect([...(await first)]).toEqual(['src:gone']);
    expect([...(await second)]).toEqual(['src:gone']);
    expect(playability.canPlay).toHaveBeenCalledTimes(1);
  });

  it('asks at most six sources at a time', async () => {
    let running = 0;
    let most = 0;
    const playability = {
      canPlay: vi.fn(async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return { state: 'playable' };
      }),
    };
    const unplayable = new UnplayableInputs({ playability, clock: () => 0, after });
    await unplayable.find(Array.from({ length: 20 }, (_, index) => `src:${index}`));
    expect(most).toBeLessThanOrEqual(6);
    expect(playability.canPlay).toHaveBeenCalledTimes(20);
  });

  it('keeps answers per household and drops expired ones', async () => {
    let at = 0;
    const playability = answers({ 'src:gone': 'missing' });
    const unplayable = new UnplayableInputs({ playability, clock: () => at, after });
    await unplayable.find(['src:gone'], { householdId: 'a' });
    await unplayable.find(['src:gone'], { householdId: 'b' });
    expect(playability.canPlay).toHaveBeenCalledTimes(2);
    at = 11 * 60 * 1000;
    await unplayable.find(['src:other'], { householdId: 'a' });
    expect([...unplayable.answers.keys()]).toEqual(['a|src:other']);
  });

  it('with no playability, nothing is ever flagged', async () => {
    const unplayable = new UnplayableInputs({ playability: null, after });
    expect([...(await unplayable.find(['src:x']))]).toEqual([]);
  });
});
