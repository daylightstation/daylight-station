import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Jimp } from 'jimp';
import { createArtAdapter } from "../../../__app_modules/media/art/server/adapters/ArtAdapter.mjs";

const noop = { warn: () => {}, info: () => {}, debug: () => {}, error: () => {} };
let tmp, imgBasePath;

async function writeWork(folder, metaLines) {
  const dir = path.join(imgBasePath, 'art', 'classic', folder);
  fs.mkdirSync(dir, { recursive: true });
  await new Jimp({ width: 16, height: 12, color: 0x808080ff }).write(path.join(dir, 'art.png'));
  fs.writeFileSync(path.join(dir, 'metadata.yaml'), `title: ${folder}\nwidth: 16\nheight: 12\n${metaLines}`);
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'artad-'));
  imgBasePath = path.join(tmp, 'img');
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('ArtAdapter honors curation', () => {
  it('never selects a hidden work', async () => {
    await writeWork('shown', "date: '1875'\n");
    await writeWork('hidden', "date: '1875'\nhidden: true\n");
    const adapter = createArtAdapter({ imgBasePath, collections: { all: {} }, logger: noop });
    const featured = await adapter.selectFeatured({ collection: 'all', pick: (arr) => arr[0] });
    expect(featured.panels[0].meta.title).toBe('shown');
  });

  it('selects a rule-miss that was tagged into the collection', async () => {
    await writeWork('odd', "date: '1500'\ntags:\n  - impressionism\n");
    const adapter = createArtAdapter({
      imgBasePath, collections: { impressionism: { dateMin: 1860, dateMax: 1900 } }, logger: noop,
    });
    const featured = await adapter.selectFeatured({ collection: 'impressionism', pick: (arr) => arr[0] });
    expect(featured.panels[0].meta.title).toBe('odd');
  });
});

describe('ArtAdapter seasonal shell', () => {
  async function writeIn(scope, folder) {
    const dir = path.join(imgBasePath, 'art', scope, folder);
    fs.mkdirSync(dir, { recursive: true });
    await new Jimp({ width: 16, height: 12, color: 0x808080ff }).write(path.join(dir, 'art.png'));
    fs.writeFileSync(path.join(dir, 'metadata.yaml'), `title: ${folder}\nwidth: 16\nheight: 12\ndate: '1800'\n`);
  }
  const collections = {
    all: {},
    classics: { folder: 'classic' },
    festive: { folder: 'holiday' },
    seasonal: { seasonal: {
      timeZone: 'America/Los_Angeles', fallback: 'classics',
      seasons: [{ name: 'xmas', from: '12-01', to: '12-31', rules: [{ rotate: ['festive'] }] }],
    } },
  };

  it('serves the in-season leaf in December and the fallback otherwise', async () => {
    await writeIn('classic', 'plain-painting');
    await writeIn('holiday', 'snowy-scene');
    const at = (iso) => createArtAdapter({ imgBasePath, collections, logger: noop, clock: () => new Date(iso) });
    const dec = await at('2026-12-10T20:00:00Z').selectFeatured({ collection: 'seasonal', pick: (a) => a[0] });
    expect(dec.panels[0].meta.title).toBe('snowy-scene');
    const jul = await at('2026-07-10T20:00:00Z').selectFeatured({ collection: 'seasonal', pick: (a) => a[0] });
    expect(jul.panels[0].meta.title).toBe('plain-painting');
  });
});
