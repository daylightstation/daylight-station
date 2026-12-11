import { afterEach, describe, expect, it } from 'vitest';
import http, { request as memoryRequest } from '../../../../tests/_lib/memory-http/proxy-memory-transport.mjs';
import express from 'express';
import { ProxyService } from './ProxyService.mjs';
import { PlexProxyAdapter } from '#adapters/proxy/PlexProxyAdapter.mjs';

/**
 * Spec S4: a fetch for a released stream session answers 410 at once. Before, Plex's
 * 404 for a stopped transcode went through the retries and came back 503, and the
 * player waited ~15 s to heal.
 */

const RELEASED = '0f8fad5b-d9cb-469f-a165-70867728950e';
const LIVE = '6804065e-268a-4eb1-8582-efe718e23505';

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}
function close(server) {
  return new Promise((resolve) => (server ? server.close(resolve) : resolve()));
}
function get(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    }).on('error', reject);
  });
}

class FastPlexProxyAdapter extends PlexProxyAdapter {
  getRetryConfig() { return { maxRetries: 20, delayMs: 1 }; }
}

describe('ProxyService — released stream sessions', () => {
  let upstream;
  let proxyApp;

  afterEach(async () => {
    await close(proxyApp);
    await close(upstream);
  });

  async function start({ status = 200, released = new Set([RELEASED]), onHit = () => {} } = {}) {
    const hits = [];
    upstream = await listen(http.createServer((req, res) => {
      hits.push(req.url.split('?')[0]);
      onHit(hits.length);
      res.writeHead(status, { 'content-type': status === 200 ? 'video/mp2t' : 'text/html' });
      res.end(status === 200 ? 'segment' : 'not found');
    }));
    const service = new ProxyService({ request: memoryRequest, logger: { debug() {}, warn() {}, error() {}, info() {} } });
    service.register(new FastPlexProxyAdapter(
      { host: `http://127.0.0.1:${upstream.address().port}`, token: 't' },
      { isReleasedSession: (key) => released.has(key) },
    ));
    const app = express();
    app.use('/api/v1/proxy/plex', service.createMiddleware('plex'));
    proxyApp = await listen(http.createServer(app));
    return { port: proxyApp.address().port, hits };
  }

  it('answers 410 with no upstream request', async () => {
    const { port, hits } = await start();
    const res = await get(port, `/api/v1/proxy/plex/video/:/transcode/universal/session/${RELEASED}/base/00003.ts`);
    expect(res.status).toBe(410);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(res.body)).toMatchObject({ reason: 'stream-session-released' });
    expect(hits).toHaveLength(0);
  });

  it('a session that was not released is forwarded', async () => {
    const { port, hits } = await start();
    const res = await get(port, `/api/v1/proxy/plex/video/:/transcode/universal/session/${LIVE}/base/00003.ts`);
    expect(res.status).toBe(200);
    expect(hits).toHaveLength(1);
  });

  it('a session released while its fetch was retrying answers 410, not 503', async () => {
    const released = new Set();
    const { port, hits } = await start({ status: 404, released, onHit: () => released.add(LIVE) });
    const res = await get(port, `/api/v1/proxy/plex/video/:/transcode/universal/session/${LIVE}/base/00505.ts`);
    expect(res.status).toBe(410);
    expect(JSON.parse(res.body)).toMatchObject({ reason: 'stream-session-released' });
    expect(hits).toHaveLength(1);
  });
});
