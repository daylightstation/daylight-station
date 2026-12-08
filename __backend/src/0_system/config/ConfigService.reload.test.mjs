// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { ConfigService } from './ConfigService.mjs';

// reloadHouseholdAppConfig must write the fresh config back into the served
// snapshot — getHouseholdAppConfig() consumers (e.g. the piano poster-wall
// progress use case) read #config, so a reload that only RETURNS the fresh
// copy leaves every other caller on boot-time values.
test('reloadHouseholdAppConfig updates what getHouseholdAppConfig serves', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-reload-'));
  // Registry path (shared/contracts/householdConfig: piano -> piano/config);
  // the flat household/config/<app>.yml fallback was retired in Phase E.
  fs.mkdirSync(path.join(dataDir, 'household', 'piano'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'household', 'piano', 'config.yml'), 'videos:\n  progress_overlay:\n    recency_days: 7\n');

  const svc = new ConfigService({
    system: { dataDir, defaultHouseholdId: 'household' },
    households: { household: { _folderName: 'household', apps: { piano: { videos: { progress_overlay: { recency_days: 7 } } } } } },
  });
  assert.equal(svc.getHouseholdAppConfig(null, 'piano').videos.progress_overlay.recency_days, 7);

  fs.writeFileSync(path.join(dataDir, 'household', 'piano', 'config.yml'), 'videos:\n  progress_overlay:\n    recency_days: 90\n');
  const fresh = svc.reloadHouseholdAppConfig(null, 'piano');
  assert.equal(fresh.videos.progress_overlay.recency_days, 90);
  assert.equal(svc.getHouseholdAppConfig(null, 'piano').videos.progress_overlay.recency_days, 90);
});

test('reloadHouseholdAppConfig on a missing file returns null and keeps the snapshot', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-reload-'));
  fs.mkdirSync(path.join(dataDir, 'household', 'config'), { recursive: true });
  const svc = new ConfigService({
    system: { dataDir, defaultHouseholdId: 'household' },
    households: { household: { _folderName: 'household', apps: { piano: { videos: {} } } } },
  });
  assert.equal(svc.reloadHouseholdAppConfig(null, 'nope'), null);
  assert.deepEqual(svc.getHouseholdAppConfig(null, 'piano'), { videos: {} });
});

// A reload is the second way an app config reaches the snapshot (POST
// /system/reload reloads every app). It must inline `$ref` blocks the same way
// the boot loader does, or the first reload would hand consumers a bare
// `{ $ref }` where their policy used to be.
test('reloadHouseholdAppConfig resolves $ref blocks like the boot loader', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-reload-'));
  const mediaDir = path.join(dataDir, 'household', 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.writeFileSync(path.join(mediaDir, 'config.yml'), 'continue_watching:\n  $ref: continue-watching.yml\n');
  fs.writeFileSync(path.join(mediaDir, 'continue-watching.yml'), 'rules:\n  - id: tv\n');
  const svc = new ConfigService({
    system: { dataDir, defaultHouseholdId: 'household' },
    households: { household: { _folderName: 'household', apps: {} } },
  });
  assert.deepEqual(svc.reloadHouseholdAppConfig(null, 'media').continue_watching, { rules: [{ id: 'tv' }] });
  assert.deepEqual(svc.getHouseholdAppConfig(null, 'media').continue_watching, { rules: [{ id: 'tv' }] });
});
