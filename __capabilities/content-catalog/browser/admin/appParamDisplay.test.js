import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const resolveParamOptions = vi.hoisted(() => vi.fn());
vi.mock('../../../../frontend/src/lib/appRegistry.js', () => ({
  getApp: () => null,
  resolveAppDisplay: () => null,
  resolveParamOptions,
}));

const { loadParamOptions } = await import('./appParamDisplay.js');

beforeEach(() => {
  vi.useFakeTimers();
  resolveParamOptions.mockReset();
  resolveParamOptions.mockImplementation(async () => [{ value: 'a', label: 'A' }]);
});

afterEach(() => {
  vi.useRealTimers();
});

it('shares one read of a parameter spec between cards', async () => {
  const param = { name: 'shared', options: 'source-1' };
  await loadParamOptions(param);
  await loadParamOptions(param);
  expect(resolveParamOptions).toHaveBeenCalledTimes(1);
});

it('reads a parameter spec again once its options are five minutes old', async () => {
  const param = { name: 'aging', options: 'source-2' };
  await loadParamOptions(param);
  vi.advanceTimersByTime(4 * 60 * 1000);
  await loadParamOptions(param);
  expect(resolveParamOptions).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2 * 60 * 1000);
  await loadParamOptions(param);
  expect(resolveParamOptions).toHaveBeenCalledTimes(2);
});
