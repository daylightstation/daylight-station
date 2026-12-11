import { describe, expect, it } from 'vitest';
import { settingsRateRequest, settingsRateOf } from './settingsRate.js';

describe('settingsRateRequest', () => {
  it('asks the settings layer for a Plex item that starts with no rate of its own', () => {
    expect(settingsRateRequest({ contentId: 'plex:643870' })).toBe('api/v1/playback-settings?contentId=plex%3A643870');
  });
  it('asks nothing for a live item, or for anything not Plex', () => {
    expect(settingsRateRequest({ contentId: 'plex:1', isLive: true })).toBeNull();
    expect(settingsRateRequest({ contentId: 'files:a.mp4' })).toBeNull();
    expect(settingsRateRequest({ contentId: null })).toBeNull();
  });
});

describe('settingsRateOf', () => {
  it('is the resolved speed', () => {
    expect(settingsRateOf({ settings: { playbackRate: { value: 1.5, source: 'personClass' } } })).toBe(1.5);
    expect(settingsRateOf({ settings: { playbackRate: { value: 1 } } })).toBe(1);
  });
  it('is null for an answer without one, or one out of range', () => {
    expect(settingsRateOf(null)).toBeNull();
    expect(settingsRateOf({ settings: {} })).toBeNull();
    expect(settingsRateOf({ settings: { playbackRate: { value: 'fast' } } })).toBeNull();
    expect(settingsRateOf({ settings: { playbackRate: { value: 9 } } })).toBeNull();
  });
});
