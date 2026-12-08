import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const resolveParamOptions = vi.hoisted(() => vi.fn());
vi.mock('../../../../frontend/src/lib/appRegistry.js', () => ({
  getApp: () => null,
  resolveAppDisplay: () => null,
  resolveParamOptions,
}));

const { loadParamOptions, findOption } = await import('./appParamDisplay.js');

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

it('finds an option by its value, or by its label in any case', () => {
  const options = [{ value: 'parent-1', label: 'Dad' }, { value: 'child-1', label: 'Robin' }];
  expect(findOption(options, 'parent-1').label).toBe('Dad');
  expect(findOption(options, 'dad').value).toBe('parent-1');
  expect(findOption(options, 'ROBIN').value).toBe('child-1');
  expect(findOption(options, 'nobody')).toBeNull();
});
