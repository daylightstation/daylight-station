import { describe, it, expect } from 'vitest';
import { PlayerConfigContextPolicy } from './PlayerConfigContextPolicy.mjs';

const configService = (block) => ({ getHouseholdAppConfig: (_h, app) => (app === 'player' ? { playback_context: block } : null) });
const block = {
  intents: { drive: { quality: 'audio', auto_adjust: 'down' }, 'watch-together': { playback_rate: 1 } },
  classes: { libraries: { 'plex/17_lectures': 'spoken' }, collections: { 'plex:5': 'home-video' } },
  defaults: { libraries: { 'plex/17_lectures': { playback_rate: 1.5 } }, collections: {} },
  ceilings: { metered: '480', devices: { 'fleet:phone': { metered: '720' } } },
};

const recordingLogger = () => {
  const events = [];
  return { events, warn: (event, data) => events.push({ event, data }) };
};

describe('PlayerConfigContextPolicy', () => {
  const p = new PlayerConfigContextPolicy({ configService: configService(block) });
  it('maps intent defaults to camelCase and knows default', () => {
    expect(p.intentDefaults('drive')).toEqual({ quality: 'audio', autoAdjust: 'down' });
    expect(p.intentDefaults('default')).toEqual({});
    expect(p.intentDefaults('nope')).toBeNull();
  });
  it('labels by collection, then library, then media kind', () => {
    expect(p.contentClassFor({ collectionKey: 'plex:5', libraryId: 'plex/17_lectures' })).toBe('home-video');
    expect(p.contentClassFor({ collectionKey: 'plex:9', libraryId: 'plex/17_lectures' })).toBe('spoken');
    expect(p.contentClassFor({ collectionKey: 'plex:9', libraryId: 'plex/1_music', mediaKind: 'track' })).toBe('music');
    expect(p.contentClassFor({ collectionKey: 'plex:9', libraryId: 'plex/2_movies', mediaKind: 'movie' })).toBe('screen');
  });
  it('answers screen when neither library nor media kind is known', () => {
    expect(p.contentClassFor({ collectionKey: null, libraryId: null, mediaKind: null })).toBe('screen');
  });
  it('a label that is not a known class falls back to the media-kind rule', () => {
    const typo = new PlayerConfigContextPolicy({ configService: configService({
      classes: { libraries: { 'plex/17_lectures': 'spokne' }, collections: { 'plex:5': 'homevideo' } },
    }) });
    expect(typo.contentClassFor({ collectionKey: 'plex:5', libraryId: 'plex/17_lectures', mediaKind: 'track' })).toBe('music');
    expect(typo.contentClassFor({ collectionKey: 'plex:5', libraryId: 'plex/17_lectures', mediaKind: 'episode' })).toBe('screen');
  });
  it('a bad collection label still lets a good library label apply', () => {
    const mixed = new PlayerConfigContextPolicy({ configService: configService({
      classes: { libraries: { 'plex/17_lectures': 'spoken' }, collections: { 'plex:5': 'nope' } },
    }) });
    expect(mixed.contentClassFor({ collectionKey: 'plex:5', libraryId: 'plex/17_lectures' })).toBe('spoken');
  });
  it('reads library defaults', () => {
    expect(p.libraryDefaults('plex/17_lectures')).toEqual({ playbackRate: 1.5 });
    expect(p.collectionDefaults('plex:1')).toEqual({});
  });
  it('drops and logs an invalid config value instead of throwing', () => {
    const logger = recordingLogger();
    const bad = new PlayerConfigContextPolicy({ logger, configService: configService({
      intents: { drive: { quality: 'potato', auto_adjust: 'down', playback_rate: 9 } },
      defaults: { libraries: { 'plex/1': { playback_rate: '1.25', quality: '720p', auto_adjust: 'sideways' } } },
    }) });
    expect(bad.intentDefaults('drive')).toEqual({ autoAdjust: 'down' });
    expect(bad.libraryDefaults('plex/1')).toEqual({ playbackRate: 1.25, quality: '720' });
    const fields = logger.events.filter((e) => e.event === 'playback.settings.config_invalid').map((e) => e.data.field);
    expect(fields).toEqual(expect.arrayContaining(['quality', 'playbackRate', 'autoAdjust']));
  });
  it('a device ceiling beats the household one', () => {
    expect(p.ceilingFor({ deviceId: 'fleet:phone', network: 'metered' })).toBe('720');
    expect(p.ceilingFor({ deviceId: 'fleet:tablet', network: 'metered' })).toBe('480');
    expect(p.ceilingFor({ deviceId: 'fleet:tablet', network: 'unmetered' })).toBeNull();
  });
  it('a ceiling must be a ladder rung; a bad one is ignored and a YAML number is read as its id', () => {
    const logger = recordingLogger();
    const c = new PlayerConfigContextPolicy({ logger, configService: configService({
      ceilings: { metered: 480, devices: { 'fleet:phone': { metered: 'auto' } }, roaming: 'tiny' },
    }) });
    expect(c.ceilingFor({ deviceId: 'fleet:phone', network: 'metered' })).toBe('480');
    expect(c.ceilingFor({ deviceId: 'fleet:phone', network: 'roaming' })).toBeNull();
    expect(logger.events.length).toBeGreaterThan(0);
  });
  it('a missing config block means defaults only', () => {
    const empty = new PlayerConfigContextPolicy({ configService: { getHouseholdAppConfig: () => null } });
    expect(empty.intentDefaults('default')).toEqual({});
    expect(empty.intentDefaults('drive')).toBeNull();
    expect(empty.contentClassFor({ collectionKey: 'x', libraryId: 'y', mediaKind: 'album' })).toBe('music');
    expect(empty.ceilingFor({ deviceId: 'x', network: 'metered' })).toBeNull();
  });
  it('reads the config per call, so a reload applies without a restart', () => {
    let current = { intents: {} };
    const live = new PlayerConfigContextPolicy({ configService: { getHouseholdAppConfig: () => ({ playback_context: current }) } });
    expect(live.intentDefaults('drive')).toBeNull();
    current = { intents: { drive: { quality: 'audio' } } };
    expect(live.intentDefaults('drive')).toEqual({ quality: 'audio' });
  });
});
