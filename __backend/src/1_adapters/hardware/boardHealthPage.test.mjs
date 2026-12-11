import { describe, it, expect, vi } from 'vitest';
import { createBoardHealthPageReader } from './boardHealthPage.mjs';

describe('board health page', () => {
  it('answers the page body, asked with a deadline', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ uptime_ms: 60_000 }) }));
    const read = createBoardHealthPageReader({ fetchImpl, timeoutMs: 2500 });
    await expect(read('http://board.example/health')).resolves.toEqual({ uptime_ms: 60_000 });
    expect(fetchImpl.mock.calls[0][0]).toBe('http://board.example/health');
    expect(fetchImpl.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('throws on a status that is not ok, and reads a body that is not JSON as empty', async () => {
    const bad = createBoardHealthPageReader({ fetchImpl: async () => ({ ok: false, status: 503 }) });
    await expect(bad('http://board.example/health')).rejects.toThrow('HTTP 503');
    const odd = createBoardHealthPageReader({ fetchImpl: async () => ({ ok: true, json: async () => { throw new SyntaxError('x'); } }) });
    await expect(odd('http://board.example/health')).resolves.toEqual({});
  });
});
