import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { YamlPlaybackPreferenceDatastore } from './YamlPlaybackPreferenceDatastore.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pbprefs-'));

describe('YamlPlaybackPreferenceDatastore', () => {
  it('answers empty for a person with no file', async () => {
    expect(await new YamlPlaybackPreferenceDatastore({ basePath: tmp() }).findPreferences('kc')).toEqual({});
  });
  it('round-trips a person file', async () => {
    const dir = tmp();
    const s = new YamlPlaybackPreferenceDatastore({ basePath: dir });
    const doc = { collections: { 'plex:643800': { default: { playbackRate: 2 } } } };
    await s.savePreferences('kc', doc);
    expect(fs.existsSync(path.join(dir, 'kc.yml'))).toBe(true);
    expect(await s.findPreferences('kc')).toEqual(doc);
  });
  it('creates the folder on first save', async () => {
    const dir = path.join(tmp(), 'playback', 'preferences');
    const s = new YamlPlaybackPreferenceDatastore({ basePath: dir });
    await s.savePreferences('kc', { classDefaults: { spoken: { playbackRate: 1.5 } } });
    expect(await s.findPreferences('kc')).toEqual({ classDefaults: { spoken: { playbackRate: 1.5 } } });
  });
  it('refuses a person id that could escape the folder', async () => {
    const s = new YamlPlaybackPreferenceDatastore({ basePath: tmp() });
    await expect(s.savePreferences('../x', {})).rejects.toThrow();
    await expect(s.findPreferences('../x')).rejects.toThrow();
  });
  it('requires a basePath', () => {
    expect(() => new YamlPlaybackPreferenceDatastore({})).toThrow();
  });
});
