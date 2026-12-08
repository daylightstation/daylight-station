import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { YamlPlaceRepository } from './YamlPlaceRepository.mjs';
import { createPlace } from '../domain/Place.mjs';

const dirs = [];
function repoAt() {
  const dir = mkdtempSync(path.join(tmpdir(), 'location-places-'));
  dirs.push(dir);
  const base = path.join(dir, 'location', 'places');
  return { base, repo: new YamlPlaceRepository({ basePath: () => base }) };
}
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

const home = createPlace({
  id: 'home', name: 'Home', kind: 'home', lat: 47.6, lng: -122.3, radiusM: 150, geofence: true,
  users: null, updatedAt: '2026-12-08T18:00:00.000Z', version: 2, mirror: { member: '12' },
});

describe('YamlPlaceRepository', () => {
  it('an absent file is an empty list', () => {
    expect(repoAt().repo.load()).toEqual({ revision: 0, places: [], retired: {} });
  });

  it('saves and reads back places, store ids and retired ids', () => {
    const { repo } = repoAt();
    repo.save({ revision: 4, places: [home], retired: { member: ['9'], kid: [] } });
    expect(repo.load()).toEqual({ revision: 4, places: [home], retired: { member: ['9'] } });
  });

  it('a corrupt file throws instead of reading as empty', () => {
    const { base, repo } = repoAt();
    mkdirSync(path.dirname(base), { recursive: true });
    writeFileSync(`${base}.yml`, 'places: [unclosed');
    expect(() => repo.load()).toThrow();
  });
});
