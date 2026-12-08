import { describe, it, expect, vi } from 'vitest';
import { UnplayableInputs } from './UnplayableInputs.mjs';

function answers(states) {
  return { canPlay: vi.fn(async (input) => ({ state: states[input] ?? 'unknown', sourceId: 'src' })) };
}

describe('UnplayableInputs', () => {
  it('finds the inputs a source answered missing; unknown is not a finding', async () => {
    const playability = answers({ 'src:gone': 'missing', 'src:here': 'playable', 'src:down': 'unknown' });
    const unplayable = new UnplayableInputs({ playability, clock: () => 0 });
    const found = await unplayable.find(['src:gone', 'src:here', 'src:down', 'src:gone']);
    expect([...found]).toEqual(['src:gone']);
    expect(playability.canPlay).toHaveBeenCalledTimes(3);
  });

  it('asks a source again only after its answer is ten minutes old', async () => {
    let at = 0;
    const playability = answers({ 'src:gone': 'missing' });
    const unplayable = new UnplayableInputs({ playability, clock: () => at });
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
    const unplayable = new UnplayableInputs({ playability, clock: () => 0 });
    expect([...(await unplayable.find(['src:x']))]).toEqual([]);
  });

  it('with no playability, nothing is ever flagged', async () => {
    const unplayable = new UnplayableInputs({ playability: null });
    expect([...(await unplayable.find(['src:x']))]).toEqual([]);
  });
});
