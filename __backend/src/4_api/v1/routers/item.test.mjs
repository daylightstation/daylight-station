import { describe, expect, it, vi } from 'vitest';
import { createItemRouter } from './item.mjs';
import { ItemService } from '../../../../../__capabilities/content-catalog/server/application/ItemService.mjs';
import {
  RegistryContentCatalogGateway,
} from '../../../../../__capabilities/content-catalog/server/adapters/RegistryContentCatalogGateway.mjs';

function handler(router, method, routePath) {
  return router.stack.find((layer) => layer.route?.path === routePath && layer.route.methods[method])
    .route.stack.at(-1).handle;
}
function response() {
  return {
    statusCode: 200, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe('item API translation', () => {
  it('preserves the container envelope and API-owned parent thumbnail URL', async () => {
    const itemService = { get: vi.fn(async () => ({
      kind: 'container', source: 'plex', localId: 'show',
      item: { id: 'plex:show', title: 'Show', itemType: 'container', metadata: { type: 'show' }, thumbnail: '/show.jpg' },
      items: [{ id: 'episode', title: 'Episode' }], info: { seasons: 1 },
      parents: { season1: { index: 1, title: 'Season 1', thumbnail: null, type: 'season' } },
    })) };
    const res = response();
    await handler(createItemRouter({ itemService }), 'get', '/:source{/*splat}')(
      { params: { source: 'plex', splat: ['show'] }, query: {} }, res, (error) => { if (error) throw error; },
    );
    expect(res.body).toMatchObject({
      id: 'plex:show', plex: 'show', source: 'plex', path: 'show', title: 'Show', label: 'Show',
      parents: { season1: { thumbnail: '/api/v1/display/plex/season1' } },
      items: [{ id: 'episode', title: 'Episode' }],
    });
  });

  it('preserves menu-log validation and response bytes from the semantic service', async () => {
    const itemService = { recordMenuSelection: vi.fn(() => ({ 'plex:1': 12 })) };
    const route = handler(createItemRouter({ itemService }), 'post', '/menu-log');
    const missing = response();
    await route({ body: {} }, missing, (error) => { if (error) throw error; });
    expect(missing).toMatchObject({ statusCode: 400, body: { error: 'assetId is required' } });
    const found = response();
    await route({ body: { assetId: 'plex:1' } }, found, (error) => { if (error) throw error; });
    expect(found.body).toEqual({ 'plex:1': 12 });
  });
});

describe('item API: gone versus unreachable', () => {
  async function getItem(adapter) {
    const registry = { get: (source) => (source === 'src' ? adapter : null) };
    const itemService = new ItemService({
      contentCatalog: new RegistryContentCatalogGateway({ registry, logger: { warn: vi.fn() } }),
      menuMemory: { getAll: () => ({}), record: vi.fn() },
    });
    const res = response();
    await handler(createItemRouter({ itemService }), 'get', '/:source{/*splat}')(
      { params: { source: 'src', splat: ['7'] }, query: {} }, res, (error) => { if (error) throw error; },
    );
    return res;
  }

  it('answers 404 not_found only when the source reports no such item', async () => {
    const res = await getItem({ reportsMissing: true, getItem: vi.fn(async () => null) });
    expect(res.statusCode).toBe(404);
    expect(res.body.code).toBe('not_found');
  });

  it('answers 503 source_unreachable when the source cannot be reached', async () => {
    const down = Object.assign(new Error('down'), { code: 'ECONNREFUSED' });
    const res = await getItem({ reportsMissing: true, getItem: vi.fn(async () => { throw down; }) });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('source_unreachable');
  });

  it('answers 503 when a source that cannot tell gives no item', async () => {
    const res = await getItem({ getItem: vi.fn(async () => null) });
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('source_unreachable');
  });
});
