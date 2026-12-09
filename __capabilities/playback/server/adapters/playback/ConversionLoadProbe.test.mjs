// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConversionLoadProbe } from './ConversionLoadProbe.mjs';

const quiet = { debug() {}, info() {}, warn: vi.fn(), error() {} };

afterEach(() => { vi.useRealTimers(); quiet.warn.mockClear(); });

describe('ConversionLoadProbe', () => {
  it('reports running encodes and one-minute load per core', async () => {
    const probe = new ConversionLoadProbe({ countActiveEncodes: async () => 3, loadAverage: () => [33, 20, 10], cpuCount: () => 16, logger: quiet });
    expect(await probe.read()).toEqual({ activeEncodes: 3, loadPerCore: 2.06 });
  });

  it('without a census the encode count is unknown, not zero', async () => {
    const probe = new ConversionLoadProbe({ loadAverage: () => [4], cpuCount: () => 16, logger: quiet });
    expect(await probe.read()).toEqual({ activeEncodes: null, loadPerCore: 0.25 });
  });

  it('a failed census or load read is unknown and never throws', async () => {
    const probe = new ConversionLoadProbe({
      countActiveEncodes: async () => { throw new Error('refused'); },
      loadAverage: () => { throw new Error('no loadavg'); },
      cpuCount: () => 16,
      logger: quiet,
    });
    expect(await probe.read()).toEqual({ activeEncodes: null, loadPerCore: null });
    expect(quiet.warn).toHaveBeenCalledWith('playback.admission.census-failed', { error: 'refused' });
  });

  it('a census that does not answer by the deadline is unknown', async () => {
    vi.useFakeTimers();
    const probe = new ConversionLoadProbe({ countActiveEncodes: () => new Promise(() => {}), deadlineMs: 300, loadAverage: () => [1], cpuCount: () => 4, logger: quiet });
    const read = probe.read();
    await vi.advanceTimersByTimeAsync(300);
    expect(await read).toEqual({ activeEncodes: null, loadPerCore: 0.25 });
    expect(quiet.warn).toHaveBeenCalledWith('playback.admission.census-timeout', { deadlineMs: 300 });
  });

  it('caches a known count and shares one in-flight read', async () => {
    let now = 0;
    const count = vi.fn(async () => 2);
    const probe = new ConversionLoadProbe({ countActiveEncodes: count, cacheMs: 5_000, nowMs: () => now, loadAverage: () => [0], cpuCount: () => 1, logger: quiet });
    await Promise.all([probe.read(), probe.read()]);
    expect(count).toHaveBeenCalledTimes(1);
    now = 4_999;
    await probe.read();
    expect(count).toHaveBeenCalledTimes(1);
    now = 5_000;
    await probe.read();
    expect(count).toHaveBeenCalledTimes(2);
  });

  it('does not cache an unknown count', async () => {
    const count = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(1);
    const probe = new ConversionLoadProbe({ countActiveEncodes: count, nowMs: () => 0, loadAverage: () => [0], cpuCount: () => 1, logger: quiet });
    expect((await probe.read()).activeEncodes).toBeNull();
    expect((await probe.read()).activeEncodes).toBe(1);
  });
});
