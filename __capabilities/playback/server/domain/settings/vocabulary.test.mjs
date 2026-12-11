import { describe, it, expect } from 'vitest';
import { ValidationError } from '#domains/core/errors/index.mjs';
import {
  CONTENT_CLASS, QUALITY_LADDER_IDS, AUTO_ADJUST, DEFAULT_INTENT,
  contentClassOf, playbackRateOf, qualityOf, autoAdjustOf, intentIdOf, settingsOf,
} from './vocabulary.mjs';

describe('settings vocabulary', () => {
  it('knows the four content classes', () => {
    expect(Object.values(CONTENT_CLASS)).toEqual(['spoken', 'screen', 'home-video', 'music']);
    expect(contentClassOf('spoken')).toBe('spoken');
    expect(contentClassOf('films')).toBeNull();
  });

  it('orders the quality ladder high to low with audio last', () => {
    expect(QUALITY_LADDER_IDS).toEqual(['2160', '1440', '1080', '720', '480', '360', '240', 'audio']);
  });

  it('accepts auto, a ladder id or a "p" suffix, and rejects anything else', () => {
    expect(qualityOf('auto')).toBe('auto');
    expect(qualityOf('480p')).toBe('480');
    expect(qualityOf(240)).toBe('240');
    expect(qualityOf('audio')).toBe('audio');
    expect(() => qualityOf('4k')).toThrow(ValidationError);
  });

  it('clamps nothing: a rate outside 0.5-3 is refused; inside is rounded to 0.05', () => {
    expect(playbackRateOf(2)).toBe(2);
    expect(playbackRateOf('1.26')).toBe(1.25);
    expect(() => playbackRateOf(4)).toThrow(ValidationError);
    expect(() => playbackRateOf('fast')).toThrow(ValidationError);
  });

  it('knows auto-adjust modes', () => {
    expect(Object.values(AUTO_ADJUST)).toEqual(['off', 'down', 'both']);
    expect(autoAdjustOf('down')).toBe('down');
    expect(() => autoAdjustOf('up')).toThrow(ValidationError);
  });

  it('accepts kebab-case intent ids and defaults a missing one', () => {
    expect(intentIdOf('watch-together')).toBe('watch-together');
    expect(intentIdOf(undefined)).toBe(DEFAULT_INTENT);
    expect(intentIdOf('')).toBe(DEFAULT_INTENT);
    expect(() => intentIdOf('Drive Mode')).toThrow(ValidationError);
  });
});

describe('settingsOf', () => {
  it('strict: normalizes every named setting', () => {
    expect(settingsOf({ playbackRate: '2', quality: '240p', autoAdjust: 'off' }, { strict: true }))
      .toEqual({ playbackRate: 2, quality: '240', autoAdjust: 'off' });
  });
  it('strict: refuses a bad value and a choice that names nothing', () => {
    expect(() => settingsOf({ playbackRate: 9 }, { strict: true })).toThrow(ValidationError);
    expect(() => settingsOf({}, { strict: true })).toThrow(ValidationError);
    expect(() => settingsOf({ foo: 1 }, { strict: true })).toThrow(ValidationError);
    expect(() => settingsOf(null, { strict: true })).toThrow(ValidationError);
  });
  it('lenient: drops bad values and answers what is left', () => {
    expect(settingsOf({ playbackRate: 9, quality: 480 })).toEqual({ quality: '480' });
    expect(settingsOf(null)).toEqual({});
    expect(settingsOf('nope')).toEqual({});
  });
  it('reads own properties only', () => {
    expect(settingsOf(Object.create({ playbackRate: 2 }))).toEqual({});
  });
});


describe('the settings ladder is the shared table', () => {
  it('names the same ids as the quality ladder table', async () => {
    const { QUALITY_IDS } = await import('#shared/contracts/media/playbackQuality.mjs');
    expect(QUALITY_LADDER_IDS).toEqual(QUALITY_IDS);
    expect(qualityOf('240p')).toBe('240');
    expect(qualityOf('360')).toBe('360');
  });
});
