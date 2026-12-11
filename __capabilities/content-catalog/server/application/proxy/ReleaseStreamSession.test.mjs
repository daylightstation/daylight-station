import { describe, expect, it, vi } from 'vitest';
import { ReleaseStreamSession } from './ReleaseStreamSession.mjs';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

function useCase(release = vi.fn(async () => ({ released: true, providerKeys: [ID] }))) {
  const keys = new Set();
  const store = {
    record: (id, { providerKeys = [] } = {}) => { [id, ...providerKeys].forEach((k) => keys.add(k)); },
    isReleased: (key) => keys.has(key),
  };
  const logger = { info: vi.fn(), warn: vi.fn() };
  return { op: new ReleaseStreamSession({ gateway: { release }, store, logger }), store, release, logger };
}

describe('ReleaseStreamSession', () => {
  it('a release asks the source, then records its keys', async () => {
    const { op, store, release, logger } = useCase(vi.fn(async () => ({ released: true, providerKeys: ['provider-key'] })));
    const result = await op.execute({ streamSessionId: ID, contentId: 'plex:41' });
    expect(release).toHaveBeenCalledWith({ streamSessionId: ID, contentId: 'plex:41' });
    expect(store.isReleased(ID)).toBe(true);
    expect(store.isReleased('provider-key')).toBe(true);
    expect(result).toEqual({ streamSessionId: ID, released: true, alreadyReleased: false });
    expect(logger.info).toHaveBeenCalledWith('playback.stream.released', expect.objectContaining({ streamSessionId: ID, contentId: 'plex:41' }));
  });

  it('a second release is idempotent: the source is not asked again', async () => {
    const { op, release } = useCase();
    await op.execute({ streamSessionId: ID });
    const again = await op.execute({ streamSessionId: ID });
    expect(release).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ streamSessionId: ID, released: true, alreadyReleased: true });
  });

  it('a source with no release still records the session (so a fetch answers 410)', async () => {
    const { op, store } = useCase(vi.fn(async () => ({ released: false, providerKeys: [] })));
    await op.execute({ streamSessionId: ID, contentId: 'files:a.mp4' });
    expect(store.isReleased(ID)).toBe(true);
  });

  it('a source that fails to release still records the session', async () => {
    const { op, store, logger } = useCase(vi.fn(async () => { throw new Error('ECONNRESET'); }));
    await op.execute({ streamSessionId: ID, contentId: 'plex:41' });
    expect(store.isReleased(ID)).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith('playback.stream.release-failed', expect.objectContaining({ streamSessionId: ID }));
  });

  it('a malformed id is the caller\'s error', async () => {
    const { op, release } = useCase();
    await expect(op.execute({ streamSessionId: '../x' })).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(op.execute({ streamSessionId: ID, contentId: 'nope' })).rejects.toMatchObject({ name: 'ValidationError' });
    expect(release).not.toHaveBeenCalled();
  });
});
