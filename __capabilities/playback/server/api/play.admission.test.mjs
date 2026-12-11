// @vitest-environment node
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import request from '../../../../tests/_lib/memory-http/request.mjs';
import { createPlayRouter } from './play.mjs';
import { createNeutralStreamRouter } from '../../../content-catalog/server/api/stream.mjs';
import { PlaybackReadService } from '../application/services/PlaybackReadService.mjs';
import { PlayResponseService } from '../application/services/PlayResponseService.mjs';
import { PlaybackRiskRepository } from '../adapters/playback/PlaybackRiskRepository.mjs';
import { ConversionLoadProbe } from '../adapters/playback/ConversionLoadProbe.mjs';
import { normalizeRiskMemory } from '../domain/playback/decideStartRung.mjs';
import { normalizeAdmission } from '../domain/playback/decideAdmission.mjs';
import { normalizeQualityLadder } from '#shared/contracts/media/qualityLadder.mjs';
import { RegistryContentCatalogGateway } from '../../../content-catalog/server/adapters/RegistryContentCatalogGateway.mjs';
import { PlexAdapter } from '../../../content-catalog/server/adapters/providers/plex/PlexAdapter.mjs';
import { SourcePlaybackStreamGateway } from '../../../../__backend/src/1_adapters/proxy/SourcePlaybackStreamGateway.mjs';
import { resolvingRegistry } from '../../../../tests/_lib/resolvingRegistry.mjs';
import { MintPlaybackStream } from '../../../content-catalog/server/application/proxy/MintPlaybackStream.mjs';

/**
 * CAPACITY ADMISSION ON THE PLAY PATH. 2026-11-27: a 10-bit HEVC film was
 * started as the third concurrent encode on a host at load ~33 on 16 cores
 * and starved from its first minute. A new video encode on a busy encoder now
 * starts a rung lower, carried exactly like explicit quality (response
 * fields, stream url, Plex decision). A copy, a direct play or a person's
 * own quality never is, and the load is not even read for them.
 */
const NOW = Date.parse('2026-11-28T08:00:00Z');
const quiet = { debug() {}, info() {}, warn() {}, error() {}, sampled() {} };
const tenBitHevc = {
  ratingKey: '778763', type: 'movie', title: 'Admission fixture', duration: 10_474_000,
  Media: [{ width: 1920, height: 1080, bitrate: 9000, videoCodec: 'hevc', audioCodec: 'aac', container: 'mkv',
    Part: [{ id: '7', key: '/library/parts/7/file.mkv', container: 'mkv', Stream: [
      { streamType: 1, codec: 'hevc', width: 1920, height: 1080, bitDepth: 10 },
      { streamType: 2, codec: 'aac', channels: 2 },
    ] }],
  }],
};
const h264 = {
  ...tenBitHevc, ratingKey: '500001',
  Media: [{ width: 1920, height: 1080, bitrate: 6000, videoCodec: 'h264', audioCodec: 'aac', container: 'mp4',
    Part: [{ id: '8', key: '/library/parts/8/file.mp4', container: 'mp4', Stream: [
      { streamType: 1, codec: 'h264', width: 1920, height: 1080, bitDepth: 8, profile: 'high' },
      { streamType: 2, codec: 'aac', channels: 2 },
    ] }],
  }],
};

async function setup({ enabled = true, admission = { enabled: true }, activeEncodes = 3, loadAverage = [8], entries = [] } = {}) {
  const decisions = [];
  const byKey = { 778763: tenBitHevc, 500001: h264 };
  const adapter = new PlexAdapter({ host: 'plex.test', token: 'test-secret', protocol: 'hls', logger: quiet }, { httpClient: { request() {} } });
  adapter.client = {
    getMetadata: async (key) => ({ MediaContainer: { Metadata: [byKey[String(key).split(':').pop()] ?? tenBitHevc] } }),
    request: async path => {
      decisions.push(new URL(path, 'http://plex.test').searchParams);
      return { MediaContainer: { generalDecisionCode: '2000', transcodeDecisionCode: '1000', Video: [{ Media: [{ Part: [{ key: '/library/parts/7/file.mkv' }] }] }] } };
    },
  };
  const registry = new Map([['plex', adapter]]);
  const riskRepository = new PlaybackRiskRepository({ state: { entries } });
  await riskRepository.load();
  const policy = normalizeQualityLadder({ enabled });
  const countActiveEncodes = vi.fn(async () => activeEncodes);
  const log = { ...quiet, info: vi.fn(), debug: vi.fn() };
  const playbackReadService = new PlaybackReadService({
    contentCatalog: new RegistryContentCatalogGateway({ registry }),
    playResponseService: new PlayResponseService({ mediaProgressMemory: { findProgress: () => null }, logger: quiet }),
    contentIdResolver: { resolve: id => ({ source: 'plex', localId: String(id).split(':').pop() }) },
    riskMemory: { repository: riskRepository, policy, settings: normalizeRiskMemory({}), environmentVersion: 'tp-1' },
    admission: {
      probe: new ConversionLoadProbe({ countActiveEncodes, loadAverage: () => loadAverage, cpuCount: () => 16, logger: quiet }),
      policy,
      settings: normalizeAdmission(admission),
    },
    nowMs: () => NOW,
    logger: log,
  });
  const app = express();
  app.use('/api/v1/play', createPlayRouter({ playbackReadService, logger: quiet }));
  app.use('/api/v1/stream', createNeutralStreamRouter({ mintPlaybackStream: new MintPlaybackStream({ gateway: new SourcePlaybackStreamGateway({ registry: resolvingRegistry(registry), logger: quiet }) }), logger: quiet }));
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ code: error.code, error: error.message }));
  return { app, decisions, log, countActiveEncodes };
}

const qualityOf = (body) => ({ maxResolution: body.maxResolution, maxVideoBitrate: body.maxVideoBitrate, qualitySource: body.qualitySource });

describe('capacity admission sets the start rung of a new encode', () => {
  it('the fourth concurrent encode starts a rung lower, in the response, the stream url and the Plex decision', async () => {
    const { app, decisions, log } = await setup({ activeEncodes: 3 });
    const res = await request(app).get('/api/v1/play/plex:778763').expect(200);
    expect(qualityOf(res.body)).toEqual({ maxResolution: '720', maxVideoBitrate: 4000, qualitySource: 'admission' });
    expect(res.body.expectedConversion).toBe('video');
    const media = new URL(res.body.mediaUrl, 'http://app.test');
    expect(media.searchParams.get('maxResolution')).toBe('720');
    expect(media.searchParams.get('maxVideoBitrate')).toBe('4000');
    await request(app).get(media.pathname + media.search).expect(302);
    expect(decisions.at(-1).get('maxVideoResolution')).toBe('720');
    expect(log.info).toHaveBeenCalledWith('playback.admission', {
      contentId: 'plex:778763', reason: 'busy', busy: ['encodes'], activeEncodes: 3, loadPerCore: 0.5,
      from: null, ceiling: { maxResolution: '720', maxVideoBitrate: 4000 },
    });
  });

  it('a third encode on a quiet host starts at the top rung', async () => {
    const { app } = await setup({ activeEncodes: 2 });
    const res = await request(app).get('/api/v1/play/plex:778763').expect(200);
    expect(qualityOf(res.body)).toEqual({ maxResolution: undefined, maxVideoBitrate: undefined, qualitySource: undefined });
    expect(new URL(res.body.mediaUrl, 'http://app.test').searchParams.get('maxResolution')).toBeNull();
  });

  it('a busy host lowers a remembered start rung further', async () => {
    const remembered = {
      contentId: 'plex:778763', scopeKey: 'display:garage', environmentVersion: 'tp-1',
      rung: { maxResolution: '720', maxVideoBitrate: 4000 }, recordedAt: '2026-11-28T06:10:00.000Z', healthyCount: 0,
    };
    const { app } = await setup({ activeEncodes: 4, entries: [remembered] });
    const res = await request(app).get('/api/v1/play/plex:778763?display=garage').expect(200);
    expect(qualityOf(res.body)).toEqual({ maxResolution: '480', maxVideoBitrate: 2000, qualitySource: 'admission' });
  });

  it.each([
    ['the ladder is off', { enabled: false }, '/api/v1/play/plex:778763'],
    ['admission is off', { admission: { enabled: false } }, '/api/v1/play/plex:778763'],
    ['a person chose quality', {}, '/api/v1/play/plex:778763?maxResolution=1080'],
    ['adaptive=false', {}, '/api/v1/play/plex:778763?adaptive=false'],
    ['the original plays direct', {}, '/api/v1/play/plex:500001'],
  ])('no lowering, and no load read, when %s', async (_label, opts, url) => {
    const { app, countActiveEncodes } = await setup({ activeEncodes: 9, loadAverage: [64], ...opts });
    const res = await request(app).get(url).expect(200);
    expect(res.body.qualitySource).toBeUndefined();
    expect(countActiveEncodes).not.toHaveBeenCalled();
  });
});
