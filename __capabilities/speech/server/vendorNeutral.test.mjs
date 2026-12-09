/**
 * Providers are adapter details. Their names, model ids and transport may not
 * appear in the domain, the application layer or the HTTP API, so changing
 * provider never touches them.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const VENDORS = /open\s*ai|polly|\baws\b|amazon|gpt-|tts-1|sigv4|node:fs|node:crypto|FileIO|sha256|\.mp3\b|https?:\/\//i;
const NEUTRAL_LAYERS = ['domain', 'application', 'api'];

function files(dir) {
  let out = [];
  let entries = [];
  try { entries = readdirSync(dir); } catch { return out; }
  for (const name of entries) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out = out.concat(files(path));
    else if (/\.(mjs|js)$/.test(name) && !/\.test\.mjs$/.test(name)) out.push(path);
  }
  return out;
}

describe('speech vendor neutrality', () => {
  it('no provider, transport or storage detail in domain, application or api', () => {
    const offenders = NEUTRAL_LAYERS
      .flatMap((layer) => files(join(ROOT, layer)))
      .filter((path) => VENDORS.test(readFileSync(path, 'utf8')))
      .map((path) => relative(ROOT, path));
    expect(offenders).toEqual([]);
  });

  it('scans real files', () => {
    for (const layer of NEUTRAL_LAYERS) expect(files(join(ROOT, layer)).length).toBeGreaterThan(0);
  });
});
