import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createListRouter } from './list.mjs';
import { ListBrowseService } from '../application/services/ListBrowseService.mjs';
import { RegistryContentCatalogGateway } from '../adapters/RegistryContentCatalogGateway.mjs';

/**
 * GET /api/v1/list/plex/<show> (2026-12-11): each season carries its summary and
 * the household's progress through it, counted once for the whole show.
 */
function appWith({ items, counts = {} }) {
  const adapter = {
    getList: vi.fn().mockResolvedValue(items),
    getItem: vi.fn().mockResolvedValue({ id: 'plex:226458', title: 'Finlayson-Fife Courses' }),
    getContainerInfo: vi.fn().mockResolvedValue({ key: '226458', type: 'show' }),
  };
  const contentIdResolver = { resolve: vi.fn().mockReturnValue({ adapter, localId: '226458', source: 'plex' }) };
  const contentQueryService = {
    enrichWithWatchState: vi.fn(async (list) => list),
    childWatchCounts: vi.fn(async () => counts),
  };
  const router = createListRouter({
    listBrowse: new ListBrowseService({
      contentCatalog: new RegistryContentCatalogGateway({ registry: { get: () => adapter } }),
      contentIdResolver, contentQueryService,
    }),
    logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
  });
  const app = express();
  app.use('/api/v1/list', router);
  return { app, contentQueryService };
}

const season = (id, title, summary) => ({
  id: `plex:${id}`, localId: String(id), title, itemType: 'container', childCount: 8,
  metadata: { type: 'season', parentTitle: 'Finlayson-Fife Courses', parentType: 'show', ...(summary ? { summary } : {}) },
});

describe('list route: a show\'s seasons', () => {
  it('carry the summary and the household watch counts, zeros kept', async () => {
    const { app, contentQueryService } = appWith({
      items: [season(226459, 'Strengthen Your Relationship', 'Eight lessons.'), season(226470, 'Season 2')],
      counts: {
        'plex:226459': { leafCount: 8, viewedLeafCount: 3, inProgressCount: 1, remainingSeconds: 18000 },
        'plex:226470': { leafCount: 3, viewedLeafCount: 0, inProgressCount: 0, remainingSeconds: 1800 },
      },
    });
    const res = await request(app).get('/api/v1/list/plex/226458');
    expect(res.status).toBe(200);
    const [first, second] = res.body.items;
    expect(first).toMatchObject({
      summary: 'Eight lessons.', leafCount: 8, viewedLeafCount: 3, inProgressCount: 1, remainingSeconds: 18000,
    });
    expect(second).toMatchObject({ leafCount: 3, viewedLeafCount: 0, inProgressCount: 0, remainingSeconds: 1800 });
    expect(second.summary).toBeUndefined();
    expect(contentQueryService.childWatchCounts).toHaveBeenCalledTimes(1);
    expect(contentQueryService.childWatchCounts).toHaveBeenCalledWith('plex', 'plex:226458');
  });

  it('the paged phone read (/expand?take=) gets them too', async () => {
    const { app } = appWith({
      items: [season(226459, 'Strengthen Your Relationship', 'Eight lessons.')],
      counts: { 'plex:226459': { leafCount: 8, viewedLeafCount: 8, inProgressCount: 0, remainingSeconds: 0 } },
    });
    const res = await request(app).get('/api/v1/list/plex/226458/expand?take=50&skip=0');
    expect(res.body.items[0]).toMatchObject({ summary: 'Eight lessons.', leafCount: 8, viewedLeafCount: 8, remainingSeconds: 0 });
  });

  it('a list with no seasons does not count anything', async () => {
    const { app, contentQueryService } = appWith({
      items: [{ id: 'plex:1', title: 'Ep', mediaUrl: '/s/1', itemType: 'leaf', metadata: { type: 'episode', summary: 'An episode.' } }],
    });
    const res = await request(app).get('/api/v1/list/plex/226459/expand');
    expect(res.body.items[0].summary).toBe('An episode.');
    expect(contentQueryService.childWatchCounts).not.toHaveBeenCalled();
  });

  it('a failed count leaves the seasons as they were', async () => {
    const { app, contentQueryService } = appWith({ items: [season(226459, 'S1', 'x')] });
    contentQueryService.childWatchCounts.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).get('/api/v1/list/plex/226458');
    expect(res.status).toBe(200);
    expect(res.body.items[0].leafCount).toBeUndefined();
  });
});
