import { describe, it, expect, vi } from 'vitest';
import { createContentPlayability } from './ContentPlayability.mjs';

function registryWith(getItem) {
  return { resolve: (contentId) => ({ adapter: { source: 'library', getItem }, localId: contentId.split(':')[1] }) };
}

describe('content playability', () => {
  it('is playable when the source finds the item', async () => {
    const playability = createContentPlayability({ registry: registryWith(async () => ({ id: 'x' })) });
    expect(await playability.canPlay('library:1')).toEqual({ state: 'playable', sourceId: 'library' });
  });

  it('passes the caller\'s abort signal through to the source', async () => {
    let seen;
    const getItem = async (_id, options) => {
      seen = options?.signal;
      return { id: 'x' };
    };
    const controller = new AbortController();
    const playability = createContentPlayability({ registry: registryWith(getItem) });
    await playability.canPlay('library:1', { signal: controller.signal });
    expect(seen).toBe(controller.signal);
  });

  it('is missing when a source that reports missing items gives none', async () => {
    const getItem = vi.fn(async () => null);
    const adapter = { source: 'library', reportsMissing: true, getItem };
    const registry = { resolve: () => ({ adapter, localId: '1' }) };
    expect(await createContentPlayability({ registry }).canPlay('library:1'))
      .toEqual({ state: 'missing', sourceId: 'library' });
    expect(getItem).toHaveBeenCalledWith('1', { strict: true });
  });

  it('is missing only when the source answers that it has no such item', async () => {
    const notFound = async () => {
      throw Object.assign(new Error('gone'), { code: 'not_found' });
    };
    const playability = createContentPlayability({ registry: registryWith(notFound) });
    expect(await playability.canPlay('library:1')).toEqual({ state: 'missing', sourceId: 'library' });
  });

  it('is unknown when the source cannot be reached or gives no answer', async () => {
    const down = async () => {
      throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
    };
    expect(await createContentPlayability({ registry: registryWith(down) }).canPlay('library:1'))
      .toEqual({ state: 'unknown', sourceId: 'library' });
    expect(await createContentPlayability({ registry: registryWith(async () => null) }).canPlay('library:1'))
      .toEqual({ state: 'unknown', sourceId: 'library' });
    expect(await createContentPlayability({ registry: { resolve: () => null } }).canPlay('other:1'))
      .toEqual({ state: 'unknown', sourceId: null });
  });
});
