import { describe, it, expect } from 'vitest';
import { applyCeiling } from './applyCeiling.mjs';

describe('applyCeiling', () => {
  it('leaves quality alone with no ceiling', () => {
    expect(applyCeiling('1080', null)).toEqual({ value: '1080', capped: false });
    expect(applyCeiling('auto', null)).toEqual({ value: 'auto', capped: false });
  });
  it('lowers a rung above the ceiling and says so', () => {
    expect(applyCeiling('1080', '480')).toEqual({ value: '480', capped: true });
  });
  it('turns auto into the ceiling, marked capped', () => {
    expect(applyCeiling('auto', '720')).toEqual({ value: '720', capped: true });
  });
  it('never raises: a rung at or below the ceiling, or audio, stays', () => {
    expect(applyCeiling('240', '480')).toEqual({ value: '240', capped: false });
    expect(applyCeiling('480', '480')).toEqual({ value: '480', capped: false });
    expect(applyCeiling('audio', '480')).toEqual({ value: 'audio', capped: false });
  });
});
