import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createQueueRouter } from './queue.mjs';
import { QueuePresentationService } from '../application/QueuePresentationService.mjs';

const item = (id) => ({ id, title: id, source: 'plex', mediaUrl: `/m/${id}`, mediaType: 'video', duration: 60, metadata: {} });
const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };

const appFor = (finalId, items) => {
  const app = express();
  app.use('/api/v1/queue', createQueueRouter({
    contentExpression: { fromQuery: () => ({ options: {} }) },
    contentAccessService: { queue: vi.fn().mockResolvedValue({ kind: 'found', source: finalId.split(':')[0], finalId, audio: null, items }) },
    queuePresentationService: new QueuePresentationService({ logger }),
    logger,
  }));
  return app;
};

describe('a queue says where its plays came from', () => {
  it('each item of a saved query\'s queue was queued from the query', async () => {
    const res = await request(appFor('query:tabernacle-songs', [item('plex:1#2'), item('plex:3#1')])).get('/api/v1/queue/query/tabernacle-songs');
    expect(res.status).toBe(200);
    expect(res.body.items.map((i) => i.playContext)).toEqual([
      { initiation: 'queue', launchedFrom: { kind: 'query', id: 'query:tabernacle-songs', name: null } },
      { initiation: 'queue', launchedFrom: { kind: 'query', id: 'query:tabernacle-songs', name: null } },
    ]);
  });
  it('a show\'s queue carries none: its episodes resume as themselves', async () => {
    const res = await request(appFor('plex:674496', [item('plex:11')])).get('/api/v1/queue/plex/674496');
    expect(res.body.items[0]).not.toHaveProperty('playContext');
  });
});
