import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from '../../../../../tests/_lib/memory-http/request.mjs';
import { createProxyRouter } from './proxy.mjs';
import { SourcePlaybackStreamGateway } from '../../../1_adapters/proxy/SourcePlaybackStreamGateway.mjs';
import { resolvingRegistry } from '../../../../../tests/_lib/resolvingRegistry.mjs';

// RQ-STEER-14: a stream mint may carry the person's track choice. Without
// one, the mint request reaching the adapter is exactly what it was before.
function app(mint) {
  const a = express();
  a.use('/proxy', createProxyRouter({ mintPlaybackStream: { execute: mint }, logger: { warn() {}, info() {} } }));
  return a;
}

describe('GET /proxy/plex/stream/:ratingKey — track choice', () => {
  it('passes no tracks when none were asked for', async () => {
    const mint = vi.fn(async () => ({ kind: 'found', url: '/x' }));
    await request(app(mint)).get('/proxy/plex/stream/665638?offset=12&session=s1').expect(302);
    expect(mint).toHaveBeenCalledWith({ contentId: 'plex:665638', startSec: 12, session: 's1', caps: {} });
  });

  it('passes the chosen audio and subtitle stream ids', async () => {
    const mint = vi.fn(async () => ({ kind: 'found', url: '/x' }));
    await request(app(mint)).get('/proxy/plex/stream/665638?subtitleStreamID=1278358&audioStreamID=1278356').expect(302);
    expect(mint).toHaveBeenCalledWith(expect.objectContaining({
      contentId: 'plex:665638', tracks: { audioStreamId: '1278356', subtitleStreamId: '1278358' },
    }));
  });

  it('ignores malformed ids', async () => {
    const mint = vi.fn(async () => ({ kind: 'found', url: '/x' }));
    await request(app(mint)).get('/proxy/plex/stream/665638?subtitleStreamID=abc').expect(302);
    expect(mint.mock.calls[0][0]).not.toHaveProperty('tracks');
  });
});

describe('SourcePlaybackStreamGateway — track choice', () => {
  const gatewayWith = (adapter) => new SourcePlaybackStreamGateway({ registry: resolvingRegistry(new Map([['plex', adapter]])), logger: { warn() {}, sampled() {} },
  });

  it('hands the tracks to the source only when present', async () => {
    const adapter = { mintStream: vi.fn(async () => ({ kind: 'found', url: '/u' })) };
    const gateway = gatewayWith(adapter);
    await gateway.mint({ contentId: 'plex:1', quality: 'auto', startSec: 0 });
    expect(adapter.mintStream).toHaveBeenLastCalledWith('1', { quality: 'auto', startSec: 0 });
    await gateway.mint({ contentId: 'plex:1', quality: 'auto', startSec: 0, tracks: { subtitleStreamId: '0' } });
    expect(adapter.mintStream).toHaveBeenLastCalledWith('1', { quality: 'auto', startSec: 0, tracks: { subtitleStreamId: '0' } });
  });
});

describe('GET /proxy/plex/stream/:ratingKey — a miss that may pass', () => {
  it('answers a transient failure 503 with Retry-After, not 404', async () => {
    const mint = vi.fn(async () => ({ kind: 'transient', reason: 'transient' }));
    const res = await request(app(mint)).get('/proxy/plex/stream/665638').expect(503);
    expect(res.headers['retry-after']).toBe('10');
    expect(res.body).toMatchObject({ reason: 'transient', retryable: true });
  });

  it('keeps 404 for an item that is not there', async () => {
    const mint = vi.fn(async () => ({ kind: 'not_found', reason: 'metadata-missing' }));
    await request(app(mint)).get('/proxy/plex/stream/665638').expect(404);
  });
});
