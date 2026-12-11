import { describe, it, expect } from 'vitest';
import { fitQuality, bestOf } from './fitQuality.mjs';

const upTo = (top, { audio = true } = {}) => {
  const rungs = ['1080', '720', '480', '360', '240'];
  return ['auto', ...rungs.slice(rungs.indexOf(top)), ...(audio ? ['audio'] : [])];
};

describe('fitQuality — a choice is a ceiling fitted to what the item offers', () => {
  it('names the best announced rung, or auto when none', () => {
    expect(bestOf(upTo('720'))).toBe('720');
    expect(bestOf(['auto'])).toBe('auto');
  });

  it('a 720p source asked for 1080 plays its best (auto), fitted', () => {
    expect(fitQuality('1080', upTo('720'))).toEqual({ value: 'auto', fitted: true });
  });

  it('asked for the source best plays auto: never transcode 720 to 720', () => {
    expect(fitQuality('720', upTo('720'))).toEqual({ value: 'auto', fitted: true });
  });

  it('asked for a lower announced rung plays that rung', () => {
    expect(fitQuality('480', upTo('720'))).toEqual({ value: '480', fitted: false });
  });

  it('asked for 240 with options down to 360 plays 360, fitted', () => {
    expect(fitQuality('240', ['auto', '720', '480', '360'])).toEqual({ value: '360', fitted: true });
  });

  it('a rung missing from the options takes the nearest one below it', () => {
    expect(fitQuality('480', ['auto', '1080', '720', '360'])).toEqual({ value: '360', fitted: true });
  });

  it('audio plays audio only when announced, else the best', () => {
    expect(fitQuality('audio', upTo('720'))).toEqual({ value: 'audio', fitted: false });
    expect(fitQuality('audio', upTo('720', { audio: false }))).toEqual({ value: 'auto', fitted: true });
  });

  it('auto stays auto', () => {
    expect(fitQuality('auto', upTo('1080'))).toEqual({ value: 'auto', fitted: false });
  });

  it('an item that announces no rungs plays auto for any rung', () => {
    expect(fitQuality('480', ['auto'])).toEqual({ value: 'auto', fitted: true });
  });

  it('unknown options (null) leave the value alone', () => {
    expect(fitQuality('480', null)).toEqual({ value: '480', fitted: false });
    expect(fitQuality('audio', null)).toEqual({ value: 'audio', fitted: false });
  });
});
