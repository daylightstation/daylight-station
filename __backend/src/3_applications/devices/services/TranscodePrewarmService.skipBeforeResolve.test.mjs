import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TranscodePrewarmService } from './TranscodePrewarmService.mjs';

// 2026-12-11: a YouTube move spent 5.3 s in /load resolving the queue through
// yt-dlp, only for the prewarm to answer `not plex`. The resolve is stubbed
// here to take 5 s on fake timers, so the time the prewarm holds a load is
// measured, not guessed.
const RESOLVE_MS = 5000;
const video = { id: 'youtube:V-pMq-Grr0A', source: 'youtube' };

function build({ withPreparationHook = true } = {}) {
  const slow = (value) => () => new Promise((resolve) => setTimeout(() => resolve(value), RESOLVE_MS));
  const contentCatalog = {
    resolvePlayables: vi.fn(slow([video])),
    preparePlayback: vi.fn(async () => ({ kind: 'unsupported', reason: 'not plex' })),
    ...(withPreparationHook ? {
      playbackPreparation: vi.fn(({ source }) => (source === 'plex'
        ? { supported: true } : { supported: false, reason: 'not plex' })),
    } : {}),
  };
  const queueService = { resolveQueue: vi.fn(async (items) => items) };
  const service = new TranscodePrewarmService({
    contentIdResolver: { resolve: (ref) => { const [source, ...rest] = ref.split(':'); return { source, localId: rest.join(':') }; } },
    contentCatalog,
    queueService,
    httpClient: { get: vi.fn(async () => ({ status: 200 })) },
    clock: { now: () => Date.now() },
    createToken: () => 'testtoken0000000',
    scheduler: { after: () => () => {} },
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
  });
  return { service, contentCatalog, queueService };
}

async function timed(promise) {
  const started = Date.now();
  let value;
  let settledAt = null;
  promise.then((v) => { value = v; settledAt = Date.now(); });
  await vi.advanceTimersByTimeAsync(RESOLVE_MS * 2);
  return { value, ms: settledAt - started };
}

/** Resolve-free elapsed time: settles before any timer moves. */
async function immediate(promise) {
  const started = Date.now();
  const value = await promise;
  return { value, ms: Date.now() - started };
}

describe('TranscodePrewarmService: a source that cannot prepare is skipped before any resolve', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-11T21:46:41.519Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('before: without the source check the prewarm waits out the 5 s resolve to say `not plex`', async () => {
    const { service } = build({ withPreparationHook: false });
    const { value, ms } = await timed(service.prewarm('youtube:V-pMq-Grr0A'));
    expect(value).toMatchObject({ status: 'skipped', reason: 'not plex' });
    expect(ms).toBe(RESOLVE_MS);
  });

  it('after: a YouTube ref answers `not plex` at once, with no resolve and the queue left for later', async () => {
    const { service, contentCatalog, queueService } = build();
    const { value, ms } = await immediate(service.prewarm('youtube:V-pMq-Grr0A', { deviceId: 'tablet' }));
    expect(ms).toBe(0);
    expect(value).toEqual({ status: 'skipped', reason: 'not plex', queueDeferred: true });
    expect(contentCatalog.resolvePlayables).not.toHaveBeenCalled();
    expect(queueService.resolveQueue).not.toHaveBeenCalled();
    expect(contentCatalog.preparePlayback).not.toHaveBeenCalled();
  });

  it('a Plex ref still resolves and prepares as before', async () => {
    const { service, contentCatalog } = build();
    contentCatalog.resolvePlayables.mockImplementation(async () => [{ id: 'plex:9', source: 'plex' }]);
    contentCatalog.preparePlayback.mockResolvedValue({ kind: 'ready', url: '/proxy/plex/9.mpd' });
    const result = await service.prewarm('plex:9');
    expect(result).toMatchObject({ status: 'ok', contentId: 'plex:9', queueContentIds: ['plex:9'] });
    expect(contentCatalog.resolvePlayables).toHaveBeenCalledTimes(1);
  });

  it('queueContentIds resolves the deferred queue on demand, without preparing playback', async () => {
    const { service, contentCatalog } = build();
    const { value, ms } = await timed(service.queueContentIds('youtube:V-pMq-Grr0A'));
    expect(value).toEqual(['youtube:V-pMq-Grr0A']);
    expect(ms).toBe(RESOLVE_MS);
    expect(contentCatalog.preparePlayback).not.toHaveBeenCalled();
  });

  it('queueContentIds answers [] rather than throwing when the resolve fails', async () => {
    const { service, contentCatalog } = build();
    contentCatalog.resolvePlayables.mockRejectedValue(new Error('yt-dlp exited 1'));
    await expect(service.queueContentIds('youtube:gone')).resolves.toEqual([]);
  });
});
