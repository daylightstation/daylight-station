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

  it('a released stream session is not minted again: it is gone (spec S4)', async () => {
    const gateway = { mint: vi.fn() };
    const releasedSessions = { isReleased: (key) => key === 'released-1' };
    const op = new MintPlaybackStream({ gateway, releasedSessions });
    await expect(op.execute({ contentId: 'plex:41', streamSessionId: 'released-1' })).resolves.toEqual({ kind: 'released' });
    expect(gateway.mint).not.toHaveBeenCalled();
  });
});
