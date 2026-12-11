// @vitest-environment node
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import request from '../../../../tests/_lib/memory-http/request.mjs';
import { createPlayRouter } from './play.mjs';
import { createNeutralStreamRouter } from '../../../content-catalog/server/api/stream.mjs';
import { PlaybackReadService } from '../application/services/PlaybackReadService.mjs';
import { PlayResponseService } from '../application/services/PlayResponseService.mjs';
import { RegistryContentCatalogGateway } from '../../../content-catalog/server/adapters/RegistryContentCatalogGateway.mjs';
import { MintPlaybackStream } from '../../../content-catalog/server/application/proxy/MintPlaybackStream.mjs';
import { SourcePlaybackStreamGateway } from '../../../../__backend/src/1_adapters/proxy/SourcePlaybackStreamGateway.mjs';
import { YouTubeAdapter } from '../../../../__backend/src/1_adapters/content/media/youtube/YouTubeAdapter.mjs';
import { YouTubeContentSource } from '../../../../__backend/src/1_adapters/content/media/youtube/YouTubeContentSource.mjs';
import { PIPED_STREAMS } from '../../../../__backend/src/1_adapters/content/media/youtube/fixtures/pipedStreams.fixture.mjs';
import { resolvingRegistry } from '../../../../tests/_lib/resolvingRegistry.mjs';

const logger = { debug() {}, info() {}, warn() {}, error() {}, sampled() {} };
const VID = 'Fx7uR2sQ0aB';

/** The real routes, DTO, catalog, stream gateway and YouTube source; only Piped's HTTP answer is faked. */
function setup() {
  const get = vi.fn(async () => ({ data: PIPED_STREAMS }));
  const piped = new YouTubeAdapter({ host: 'http://piped.invalid', httpClient: { get }, logger });
  const registry = new Map([['youtube', new YouTubeContentSource({ pipedAdapter: piped, logger })]]);
  const contentCatalog = new RegistryContentCatalogGateway({ registry });
  const playResponseService = new PlayResponseService({ mediaProgressMemory: { findProgress: () => null }, logger });
  const playbackReadService = new PlaybackReadService({ contentCatalog, playResponseService,
    contentIdResolver: { resolve: (id) => ({ source: 'youtube', localId: String(id).replace(/^youtube:/, '') }) }, logger });
  const app = express();
  app.use('/api/v1/play', createPlayRouter({ playbackReadService, logger }));
  app.use('/api/v1/stream', createNeutralStreamRouter({ mintPlaybackStream: new MintPlaybackStream({ gateway: new SourcePlaybackStreamGateway({ registry: resolvingRegistry(registry), logger }) }), logger }));
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ code: error.code, error: error.message }));
  return { app, get };
}

describe('YouTube on the quality interface', () => {
  it('the play answer announces real rungs, and auto still plays the muxed stream', async () => {
    const { app, get } = setup();
    const res = await request(app).get(`/api/v1/play/youtube:${VID}`).expect(200);
    expect(res.body.qualityOptions).toEqual([
      { id: 'auto' }, { id: '1080', format: 'dash' }, { id: '720', format: 'dash' }, { id: '480', format: 'dash' },
      { id: '360', format: 'dash' }, { id: '240', format: 'dash' }, { id: 'audio', format: 'dash' },
    ]);
    expect(res.body.mediaUrl).toMatch(/^\/api\/v1\/proxy\/stream\?src=/);
    expect(res.body.mediaType).toBe('video');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('a play at a rung answers the neutral stream request, which serves that rung as DASH through the proxy', async () => {
    const { app } = setup();
    const play = await request(app).get(`/api/v1/play/youtube:${VID}?quality=720&session=viewer-one`).expect(200);
    expect(play.body).toMatchObject({ quality: '720', mediaType: 'dash_video', format: 'dash_video' });
    const media = new URL(play.body.mediaUrl, 'http://app.test');
    expect(media.pathname).toBe(`/api/v1/stream/youtube:${VID}`);
    expect(media.searchParams.get('quality')).toBe('720');

    const stream = await request(app).get(media.pathname + media.search).expect(200);
    expect(stream.headers['content-type']).toMatch(/^application\/dash\+xml/);
    expect(stream.headers['x-delivered-quality']).toBe('720');
    expect(stream.headers['cache-control']).toBe('no-store');
    expect(stream.text).toContain('<BaseURL>/api/v1/proxy/stream?src=');
    expect(stream.text).toContain('itag%3D136');
  });

  it('the phone\'s request at auto redirects to the muxed stream as before', async () => {
    const { app } = setup();
    const res = await request(app).get(`/api/v1/stream/youtube:${VID}?quality=auto&session=daylight-phone`).expect(302);
    expect(res.headers.location).toMatch(/^\/api\/v1\/proxy\/stream\?src=.*itag%3D18/);
    expect(res.headers['x-delivered-quality']).toBe('360');
  });

  it('audio only from the phone is the DASH manifest of the sound', async () => {
    const { app } = setup();
    const res = await request(app).get(`/api/v1/stream/youtube:${VID}?quality=audio`).expect(200);
    expect(res.headers['x-delivered-quality']).toBe('audio');
    expect(res.text).not.toContain('contentType="video"');
  });
});
