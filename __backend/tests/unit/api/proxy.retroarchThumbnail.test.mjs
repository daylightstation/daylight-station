// @vitest-environment node
// __backend/tests/unit/api/proxy.retroarchThumbnail.test.mjs
//
// Disk cache + retry for /proxy/retroarch/thumbnail/*.
// Eliminates repeated device round-trips and surfaces real failures (503) so
// the client can retry, instead of returning a placeholder SVG that masks them.

import { describe, it, afterAll as after } from 'vitest';
import assert from 'node:assert';
import express from 'express';
import { wireRequest } from '../../../../tests/_lib/memory-http/http-wire.mjs';
import fs from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import { createProxyRouter } from '../../../src/4_api/v1/routers/proxy.mjs';
import { RemoteThumbnailService } from "../../../../__capabilities/content-catalog/server/application/proxy/RemoteThumbnailService.mjs";
import { FilesystemProxyAssetCache } from '../../../src/1_adapters/proxy/FilesystemProxyAssetCache.mjs';
import { DeviceFileThumbnailSource } from '../../../src/1_adapters/proxy/DeviceFileThumbnailSource.mjs';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG signature
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // minimal IHDR
]);

let tmpDirs = [];

function freshTmpDir() {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'retroarch-cache-test-'));
  tmpDirs.push(dir);
  return dir;
}

/** An IDeviceFileSource whose read() is the test's. */
const fileSourceFrom = (readImpl) => ({ list: async () => [], read: readImpl });
const pngFile = () => ({ contentType: 'image/png', bytes: PNG_BYTES });

function makeApp({ mediaBasePath, retroarchProxy, readImpl }) {
  const app = express();
  const logger = { info() {}, error() {}, warn() {}, debug() {} };
  const remoteThumbnailService = retroarchProxy
    ? new RemoteThumbnailService({
      cache: new FilesystemProxyAssetCache({ mediaBasePath }),
      source: new DeviceFileThumbnailSource({ fileSource: fileSourceFrom(readImpl), thumbnailsPath: retroarchProxy.thumbnailsPath }),
      delay: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
      retryDelayMs: retroarchProxy.retryDelayMs ?? 1500,
      logger,
    })
    : null;
  const router = createProxyRouter({ remoteThumbnailService, logger });
  app.use('/', router);
  return app;
}

async function getReq(app, path) {
  const response = await wireRequest(app, 'GET', path);
  return { status: response.status, headers: response.headers, body: response.bytes };
}

after(() => {
  for (const dir of tmpDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

describe('GET /proxy/retroarch/thumbnail/* — disk cache + retry', () => {
  it('serves from disk cache when cache file exists (X-Cache: HIT, immutable)', async () => {
    const mediaBasePath = freshTmpDir();
    const cacheFile = nodePath.join(mediaBasePath, 'img', 'retroarch', 'thumbs', 'snes', 'mario.png');
    fs.mkdirSync(nodePath.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, PNG_BYTES);

    const app = makeApp({
      mediaBasePath,
      retroarchProxy: { thumbnailsPath: '/thumbs' },
      readImpl: async () => { throw new Error('the device should not be read on a disk hit'); },
    });

    const res = await getReq(app, '/retroarch/thumbnail/snes/mario.png');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, PNG_BYTES);
    assert.strictEqual(res.headers['x-cache'], 'HIT');
    assert.match(res.headers['cache-control'] || '', /immutable/);
  });

  it('on disk miss, reads the device file, writes to disk, serves with X-Cache: MISS', async () => {
    const mediaBasePath = freshTmpDir();
    const reads = [];
    const app = makeApp({
      mediaBasePath,
      retroarchProxy: { thumbnailsPath: '/thumbs/', retryDelayMs: 0 },
      readImpl: async (path) => { reads.push(path); return pngFile(); },
    });

    const res = await getReq(app, '/retroarch/thumbnail/Nintendo%2064/Named_Boxarts/Mario%20Kart.png');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.body, PNG_BYTES);
    assert.strictEqual(res.headers['x-cache'], 'MISS');
    assert.strictEqual(res.headers['content-type'], 'image/png');
    assert.match(res.headers['cache-control'] || '', /immutable/);
    // The device is asked for the plain absolute path; encoding is the provider's job.
    assert.deepStrictEqual(reads, ['/thumbs/Nintendo 64/Named_Boxarts/Mario Kart.png']);

    const cacheFile = nodePath.join(mediaBasePath, 'img', 'retroarch', 'thumbs', 'Nintendo 64', 'Named_Boxarts', 'Mario Kart.png');
    assert.ok(fs.existsSync(cacheFile), 'cache file should be written to disk');
    assert.deepStrictEqual(fs.readFileSync(cacheFile), PNG_BYTES);
  });

  it('retries the device once when the first read fails, succeeds on second', async () => {
    let reads = 0;
    const app = makeApp({
      mediaBasePath: freshTmpDir(),
      retroarchProxy: { thumbnailsPath: '/thumbs', retryDelayMs: 0 },
      readImpl: async () => {
        reads += 1;
        if (reads === 1) throw Object.assign(new Error('connection reset'), { code: 'unavailable' });
        return pngFile();
      },
    });

    const res = await getReq(app, '/retroarch/thumbnail/nes/contra.png');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(reads, 2);
  });

  it('returns 503 with Cache-Control: no-store when both reads fail', async () => {
    let reads = 0;
    const app = makeApp({
      mediaBasePath: freshTmpDir(),
      retroarchProxy: { thumbnailsPath: '/thumbs', retryDelayMs: 0 },
      readImpl: async () => {
        reads += 1;
        throw Object.assign(new Error('device down'), { code: 'unavailable' });
      },
    });

    const res = await getReq(app, '/retroarch/thumbnail/gba/metroid.png');
    assert.strictEqual(res.status, 503);
    assert.strictEqual(reads, 2);
    assert.match(res.headers['cache-control'] || '', /no-store/);
  });

  it('rejects path traversal with 403 (existing behavior preserved)', async () => {
    const app = makeApp({
      mediaBasePath: freshTmpDir(),
      retroarchProxy: { thumbnailsPath: '/thumbs' },
      readImpl: async () => { throw new Error('should not read'); },
    });
    const res = await getReq(app, '/retroarch/thumbnail/..%2Fetc%2Fpasswd');
    assert.strictEqual(res.status, 403);
  });

  it('returns 503 when retroarchProxy is not configured (existing behavior preserved)', async () => {
    const app = makeApp({
      mediaBasePath: freshTmpDir(),
      retroarchProxy: undefined,
      readImpl: async () => { throw new Error('should not read'); },
    });
    const res = await getReq(app, '/retroarch/thumbnail/snes/foo.png');
    assert.strictEqual(res.status, 503);
  });
});
