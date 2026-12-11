import { describe, it, expect } from 'vitest';
import { resolvePlaybackSettings } from './resolvePlaybackSettings.mjs';

const course = { contentClass: 'spoken' };
const remembered = { playbackRate: 2, quality: '480' };
const drive = { quality: 'audio', autoAdjust: 'down' };
const value = (r) => ({ rate: r.playbackRate.value, quality: r.quality.value });

describe('resolvePlaybackSettings — the spec worked example', () => {
  it('course at the desk: both remembered for this course', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { remembered } });
    expect(value(r)).toEqual({ rate: 2, quality: '480' });
    expect(r.playbackRate.source).toBe('remembered');
  });

  it('a song: music class, 1x, audio', () => {
    const r = resolvePlaybackSettings({ contentClass: 'music', layers: {} });
    expect(value(r)).toEqual({ rate: 1, quality: 'audio' });
    expect(r.playbackRate.source).toBe('class');
  });

  it('a home video and a movie: 1x and best', () => {
    for (const contentClass of ['home-video', 'screen']) {
      expect(value(resolvePlaybackSettings({ contentClass, layers: {} }))).toEqual({ rate: 1, quality: 'auto' });
    }
  });

  it('course in the car: speed falls back to the course, quality from drive', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { intent: drive, rememberedDefault: remembered } });
    expect(value(r)).toEqual({ rate: 2, quality: 'audio' });
    expect(r.playbackRate.source).toBe('rememberedDefault');
    expect(r.quality.source).toBe('intent');
  });

  it('course with the family: the picked intent wins over the course memory', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { intent: { playbackRate: 1, quality: 'auto' }, rememberedDefault: remembered } });
    expect(value(r)).toEqual({ rate: 1, quality: 'auto' });
  });
});

describe('resolvePlaybackSettings — order and ceiling', () => {
  it('an explicit choice beats everything', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { explicit: { playbackRate: 1.5 }, remembered } });
    expect(r.playbackRate).toEqual({ value: 1.5, source: 'explicit' });
  });

  it('a spoken item with nothing set takes the person class default', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { personClass: { playbackRate: 1.75 } } });
    expect(r.playbackRate).toEqual({ value: 1.75, source: 'personClass' });
  });

  it('a library default sits under a collection default', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { collection: { quality: '720' }, library: { quality: '360' } } });
    expect(r.quality.value).toBe('720');
    expect(r.quality.source).toBe('collection');
  });

  it('the ceiling caps quality and keeps what was asked', () => {
    const r = resolvePlaybackSettings({ contentClass: 'screen', layers: {}, ceiling: '480' });
    expect(r.quality).toEqual({ value: '480', source: 'class', requested: 'auto', capped: true });
  });

  it('auto-adjust defaults to down', () => {
    expect(resolvePlaybackSettings({ contentClass: 'screen', layers: {} }).autoAdjust).toEqual({ value: 'down', source: 'class' });
  });
});

describe('resolvePlaybackSettings — layer values are validated', () => {
  it('remembered for this intent beats the intent default', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { remembered: { quality: '240' }, intent: drive } });
    expect(r.quality).toMatchObject({ value: '240', source: 'remembered' });
  });

  it('normalizes layer values', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { collection: { quality: '240p', playbackRate: '1.26' } } });
    expect(r.quality.value).toBe('240');
    expect(r.playbackRate).toEqual({ value: 1.25, source: 'collection' });
  });

  it('a numeric quality under a ceiling is not raised', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { collection: { quality: 240 } }, ceiling: '720' });
    expect(r.quality).toMatchObject({ value: '240', capped: false, source: 'collection' });
  });

  it('an invalid value is skipped and the next level answers', () => {
    const r = resolvePlaybackSettings({ ...course, layers: {
      remembered: { playbackRate: 9, quality: '4k', autoAdjust: 'up' },
      library: { playbackRate: 1.5 },
    } });
    expect(r.playbackRate).toEqual({ value: 1.5, source: 'library' });
    expect(r.quality.source).toBe('class');
    expect(r.autoAdjust.source).toBe('class');
  });

  it('reads only own properties of a layer', () => {
    const layer = Object.create({ playbackRate: 2 });
    expect(resolvePlaybackSettings({ ...course, layers: { remembered: layer } }).playbackRate.source).toBe('class');
  });
});


describe('resolvePlaybackSettings — fitted to the announced options', () => {
  const to = (top) => ['auto', ...['1080', '720', '480', '360', '240'].filter((id) => Number(id) <= Number(top)), 'audio'];

  it('a 720p source asked for 1080 plays auto, fitted', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { remembered: { quality: '1080' } }, options: to('720') });
    expect(r.quality).toMatchObject({ value: 'auto', requested: '1080', fitted: true, best: '720' });
  });

  it('asked for 480 plays 480', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { remembered: { quality: '480' } }, options: to('720') });
    expect(r.quality).toMatchObject({ value: '480', fitted: false });
  });

  it('asked for 240 with options down to 360 plays 360', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { remembered: { quality: '240' } }, options: ['auto', '720', '480', '360'] });
    expect(r.quality).toMatchObject({ value: '360', fitted: true });
  });

  it('audio not announced plays the best', () => {
    const r = resolvePlaybackSettings({ ...course, layers: { intent: drive }, options: ['auto', '720', '480'] });
    expect(r.quality).toMatchObject({ value: 'auto', requested: 'audio', fitted: true, best: '720' });
  });

  it('a ceiling of 720 on auto with a 1080 source plays 720, capped', () => {
    const r = resolvePlaybackSettings({ contentClass: 'screen', layers: {}, ceiling: '720', options: to('1080') });
    expect(r.quality).toMatchObject({ value: '720', capped: true, fitted: false });
  });

  it('a ceiling of 720 on auto with a 480 source plays auto', () => {
    const r = resolvePlaybackSettings({ contentClass: 'screen', layers: {}, ceiling: '720', options: to('480') });
    expect(r.quality).toMatchObject({ value: 'auto', capped: true, fitted: true, best: '480' });
  });
});
