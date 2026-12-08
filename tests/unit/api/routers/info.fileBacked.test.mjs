// A file-backed source answers 404 not_found only for a file that is not
// there (ENOENT/ENOTDIR). When its store cannot be read (EIO, ESTALE,
// EACCES: an unavailable mount) it answers 503 source_unreachable, never "gone".
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createInfoRouter } from '../../../../__capabilities/content-catalog/server/api/info.mjs';
import {
  ContentAccessService,
} from '../../../../__capabilities/content-catalog/server/application/ContentAccessService.mjs';
import {
  RegistryContentCatalogGateway,
} from '../../../../__capabilities/content-catalog/server/adapters/RegistryContentCatalogGateway.mjs';
import { FileAdapter } from '../../../../__backend/src/1_adapters/content/media/files/FileAdapter.mjs';
import { MediaAdapter } from '../../../../__backend/src/1_adapters/content/media/media/MediaAdapter.mjs';
import {
  SingalongAdapter,
} from '../../../../__capabilities/content-catalog/server/adapters/providers/singalong/SingalongAdapter.mjs';
import {
  ReadalongAdapter,
} from '../../../../__capabilities/content-catalog/server/adapters/providers/readalong/ReadalongAdapter.mjs';
import {
  LocalContentAdapter,
} from '../../../../__capabilities/content-catalog/server/adapters/providers/local-content/LocalContentAdapter.mjs';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

function appFor(source, adapter) {
  const registry = { get: (name) => (name === source ? adapter : null) };
  const contentIdResolver = {
    resolve: (compoundId) => {
      const colon = compoundId.indexOf(':');
      const name = compoundId.slice(0, colon);
      return name === source ? { source, localId: compoundId.slice(colon + 1), adapter } : null;
    },
  };
  const app = express();
  app.use('/info', createInfoRouter({
    contentAccessService: new ContentAccessService({
      contentIdResolver,
      contentCatalog: new RegistryContentCatalogGateway({ registry, logger }),
    }),
    logger,
  }));
  return app;
}

let scratch;
let locked;

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'file-backed-'));
  // A directory nobody may enter: every path under it fails with EACCES,
  // as an unreadable mount does.
  locked = path.join(scratch, 'locked');
  fs.mkdirSync(path.join(locked, 'store'), { recursive: true });
  fs.chmodSync(locked, 0o000);
});

afterEach(() => {
  fs.chmodSync(locked, 0o755);
  fs.rmSync(scratch, { recursive: true, force: true });
});

function readableStore() {
  const store = path.join(scratch, 'store');
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(path.join(store, 'something-else.txt'), 'x');
  return store;
}

// A dropped NFS mount leaves its mountpoint behind, readable and empty.
function emptyMountpoint() {
  const store = path.join(scratch, 'mountpoint');
  fs.mkdirSync(store, { recursive: true });
  return store;
}

const unreadableStore = () => path.join(locked, 'store');

const families = [
  {
    name: 'files',
    make: (store) => new FileAdapter({ mediaBasePath: store }),
    id: 'files:video/nothing-here.mp4',
    itemFile: 'video/nothing-here.mp4',
  },
  {
    name: 'media',
    make: (store) => new MediaAdapter({ mediaBasePath: store }),
    id: 'media:video/nothing-here.mp4',
    itemFile: 'video/nothing-here.mp4',
  },
  {
    name: 'singalong',
    make: (store) => new SingalongAdapter({ dataPath: store, mediaPath: store }),
    id: 'singalong:hymn/nothing-here',
    itemFile: 'hymn/nothing-here.yml',
  },
  {
    name: 'readalong',
    make: (store) => new ReadalongAdapter({ dataPath: store, mediaPath: store }),
    id: 'readalong:poetry/nothing-here',
    itemFile: 'poetry/nothing-here.yml',
  },
  {
    name: 'local-content',
    make: (store) => new LocalContentAdapter({ dataPath: store, mediaPath: store, logger }),
    id: 'local-content:poem:nothing-here',
    itemFile: 'readalong/poetry/nothing-here.yml',
  },
];

describe.each(families)('$name: gone versus unreachable', ({ name, make, id, itemFile }) => {
  it('declares that it reports missing items', () => {
    expect(make(readableStore()).reportsMissing).toBe(true);
  });

  it('answers 404 not_found for a file that is not there', async () => {
    const response = await request(appFor(name, make(readableStore()))).get(`/info/${id}`);
    expect(response.status).toBe(404);
    expect(response.body.code).toBe('not_found');
  });

  it('answers 503 when the item\'s file is there but could not be read', async () => {
    const store = readableStore();
    fs.mkdirSync(path.dirname(path.join(store, itemFile)), { recursive: true });
    fs.writeFileSync(path.join(store, itemFile), '');
    const adapter = make(store);
    // The read failed and was swallowed (a parse error, an unsupported file).
    adapter._readItem = async () => null;
    const response = await request(appFor(name, adapter)).get(`/info/${id}`);
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('source_unreachable');
  });

  it('answers 503 source_unreachable when its store is an empty mountpoint', async () => {
    const response = await request(appFor(name, make(emptyMountpoint()))).get(`/info/${id}`);
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('source_unreachable');
  });

  it('answers 503 source_unreachable when its store cannot be read', async () => {
    const response = await request(appFor(name, make(unreadableStore()))).get(`/info/${id}`);
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('source_unreachable');
  });
});

describe('readalong: an id whose collection leaves the data root', () => {
  it('answers 404 not_found, as an id that names nothing', async () => {
    const adapter = new ReadalongAdapter({ dataPath: readableStore(), mediaPath: readableStore() });
    const response = await request(appFor('readalong', adapter)).get('/info/readalong:po..etry/x');
    expect(response.status).toBe(404);
    expect(response.body.code).toBe('not_found');
  });
});
