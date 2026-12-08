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
