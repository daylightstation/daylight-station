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
