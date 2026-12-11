import { describe, test, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createNeutralStreamRouter } from '../../../../__capabilities/content-catalog/server/api/stream.mjs';
import { SourcePlaybackStreamGateway } from '#adapters/proxy/SourcePlaybackStreamGateway.mjs';
import { resolvingRegistry } from '../../../_lib/resolvingRegistry.mjs';
import { MintPlaybackStream } from "../../../../__capabilities/content-catalog/server/application/proxy/MintPlaybackStream.mjs";

/**
 * Each call to this route mints a Plex transcode session, and the route logged
 * nothing at all on success — 19 lines, zero log calls. On 2026-08-16 it minted
 * 495 sessions in four minutes and produced not one line of our own telemetry;
 * the incident was reconstructed from Plex's server log.
 */
function harness({ mediaUrl = 'http://plex.example/video/:/transcode/x.mpd', reason } = {}) {
  const logger = {
    sampled: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  const adapter = {
    mintStream: vi.fn(async () => (mediaUrl
      ? { kind: 'found', url: mediaUrl, streamSessionId: null, deliveredQuality: '720' }
      : { kind: 'not_found', reason })),
  };
  const registry = { get: (name) => (name === 'plex' ? adapter : null) };
  const gateway = new SourcePlaybackStreamGateway({ registry: resolvingRegistry(registry), logger });
  const mintPlaybackStream = new MintPlaybackStream({ gateway });

  const app = express();
  app.use('/api/v1/stream', createNeutralStreamRouter({ mintPlaybackStream, logger }));
  return { app, logger, adapter };
}

const sampledCalls = (logger, event) =>
  logger.sampled.mock.calls.filter(([name]) => name === event);

describe('GET /api/v1/stream/:contentId — mint accounting', () => {
  let h;
  beforeEach(() => { h = harness(); });

  test('logs one sampled playback.stream.mint per successful mint', async () => {
    await request(h.app).get('/api/v1/stream/plex:694719?start=120');

    const calls = sampledCalls(h.logger, 'playback.stream.mint');
    expect(calls, 'a mint produced no log line').toHaveLength(1);
    expect(calls[0][1]).toMatchObject({ contentId: 'plex:694719', startSec: 120, deliveredQuality: '720' });
    // Budgeted, so a storm reports an aggregate instead of 495 lines.
    expect(calls[0][2]).toMatchObject({ maxPerMinute: 20 });
  });

  test('carries the client session id when the caller supplies one', async () => {
    await request(h.app).get('/api/v1/stream/plex:694719?session=IIni70e01E');

    expect(sampledCalls(h.logger, 'playback.stream.mint')[0][1]).toMatchObject({ session: 'IIni70e01E' });
  });

  // Absence has to be unambiguous: a missing field must say WHICH absence it
  // is, so `null` here means "the caller sent no session", never "unmeasured".
  test('records a null session rather than omitting the field', async () => {
    await request(h.app).get('/api/v1/stream/plex:694719');

    expect(sampledCalls(h.logger, 'playback.stream.mint')[0][1]).toHaveProperty('session', null);
  });

  test('counts every repeat — the storm was one ratingKey minted over and over', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(h.app).get('/api/v1/stream/plex:694719');
    }
    expect(sampledCalls(h.logger, 'playback.stream.mint')).toHaveLength(5);
  });

  test('a mint that yields no URL logs a failure, not a success', async () => {
    const failing = harness({ mediaUrl: null, reason: 'no-media-part' });

    const res = await request(failing.app).get('/api/v1/stream/plex:694719');

    expect(res.status).toBe(404);
    expect(sampledCalls(failing.logger, 'playback.stream.mint')).toHaveLength(0);
    expect(failing.logger.warn).toHaveBeenCalledWith(
      'playback.stream.mint-failed',
      expect.objectContaining({ contentId: 'plex:694719', reason: 'no-media-part' }),
    );
  });

  test('a missing adapter is skipped, and says so', async () => {
    const app = express();
    const logger = { sampled: vi.fn(), warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() };
    const gateway = new SourcePlaybackStreamGateway({ registry: resolvingRegistry({ get: () => null }), logger });
    app.use('/api/v1/stream', createNeutralStreamRouter({ mintPlaybackStream: new MintPlaybackStream({ gateway }), logger }));

    const res = await request(app).get('/api/v1/stream/plex:694719');

    expect(res.status).toBe(404);
    expect(logger.info).toHaveBeenCalledWith(
      'playback.stream.mint-unsupported',
      expect.objectContaining({ contentId: 'plex:694719', hasSource: false }),
    );
  });
});
