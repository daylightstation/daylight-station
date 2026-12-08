import { describe, expect, it, vi } from 'vitest';
import { PlexAdapter } from './PlexAdapter.mjs';

function adapter() {
  const logger = { error: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const plex = new PlexAdapter(
    { host: 'http://plex.test:32400', token: 't', logger },
    { httpClient: { get: vi.fn(), post: vi.fn() }, logger },
  );
  plex.client.getMetadata = vi.fn().mockResolvedValue({ MediaContainer: { Metadata: [{
    ratingKey: '10', type: 'movie', title: 'A Film', duration: 1000,
  }] } });
  plex.client.getContainer = vi.fn().mockResolvedValue({ MediaContainer: { title1: 'A Shelf', size: 0 } });
  return plex;
}

describe('Plex getItem and the caller\'s signal', () => {
  it('passes an abort signal to the item read', async () => {
    const plex = adapter();
    const controller = new AbortController();
    await plex.getItem('plex:10', { signal: controller.signal });
    expect(plex.client.getMetadata).toHaveBeenCalledWith('10', { signal: controller.signal });
  });

  it('passes an abort signal to the container read', async () => {
    const plex = adapter();
    const controller = new AbortController();
    await plex.getItem('plex:library/sections/1/all', { signal: controller.signal });
    expect(plex.client.getContainer.mock.calls[0][1]).toEqual({ signal: controller.signal });
  });
});

describe('Plex getItem, strict: gone versus unreachable', () => {
  it('declares that it reports missing items', () => {
    expect(adapter().reportsMissing).toBe(true);
  });

  it('answers null when Plex says there is no such item', async () => {
    const plex = adapter();
    plex.client.getMetadata = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 404 }));
    expect(await plex.getItem('plex:10', { strict: true })).toBeNull();
  });

  it('throws when Plex cannot be reached', async () => {
    const plex = adapter();
    plex.client.getMetadata = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'TIMEOUT' }));
    await expect(plex.getItem('plex:10', { strict: true })).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('without strict, still answers null on any failure', async () => {
    const plex = adapter();
    plex.client.getMetadata = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'TIMEOUT' }));
    expect(await plex.getItem('plex:10')).toBeNull();
  });
});
