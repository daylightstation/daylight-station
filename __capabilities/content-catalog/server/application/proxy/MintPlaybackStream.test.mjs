import { describe, expect, it, vi } from 'vitest';
import { MintPlaybackStream } from './MintPlaybackStream.mjs';

describe('MintPlaybackStream', () => {
  it('asks the gateway with the normalized request', async () => {
    const gateway = { mint: vi.fn(async () => ({ kind: 'found', url: '/x', streamSessionId: 'abcdefgh', deliveredQuality: '240' })) };
    await new MintPlaybackStream({ gateway }).execute({ contentId: 'plex:41', quality: '240p' });
    expect(gateway.mint).toHaveBeenCalledWith({ contentId: 'plex:41', quality: '240' });
  });

  it('a bad request never reaches the gateway', async () => {
    const gateway = { mint: vi.fn() };
    await expect(new MintPlaybackStream({ gateway }).execute({ contentId: 'plex:41', quality: 'huge' })).rejects.toMatchObject({ name: 'ValidationError' });
    expect(gateway.mint).not.toHaveBeenCalled();
  });
});
