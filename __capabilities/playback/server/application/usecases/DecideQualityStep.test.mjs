// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { DecideQualityStep } from './DecideQualityStep.mjs';

const OPTIONS = [{ id: 'auto' }, { id: '1080' }, { id: '720' }, { id: '480' }, { id: '360' }, { id: '240' }, { id: 'audio' }];
const quiet = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

function setup({ ladder = {} } = {}) {
  const resolver = { execute: vi.fn(async () => ({ context: {}, settings: {}, options: OPTIONS })) };
  const logger = quiet();
  const useCase = new DecideQualityStep({ settingsResolver: resolver, readLadderConfig: () => ladder, logger });
  return { useCase, resolver, logger };
}

/** Three stalls in the last 30 s with little buffer and slow growth: a deficit. */
function stalling(now) {
  return {
    atMs: now,
    playbackRate: 1,
    stalls: [0, 10_000, 20_000].map((t) => ({ atMs: now - 30_000 + t, bufferAheadSec: 0.5, growthRate: 0.3 })),
    samples: [],
    seeks: [{ atMs: now - 120_000, source: 'start' }],
  };
}

describe('DecideQualityStep', () => {
  it('a deficit steps down one announced rung, logged, nothing remembered', async () => {
    const { useCase, resolver, logger } = setup();
    const now = 1_000_000;
    const r = await useCase.execute({ contentId: 'plex:41', autoAdjust: 'down', resolved: 'auto', current: '1080', evidence: stalling(now), steps: [] });
    expect(r).toMatchObject({ action: 'step', to: '720', direction: 'down' });
    expect(resolver.execute).toHaveBeenCalledWith({ contentId: 'plex:41' });
    expect(logger.info).toHaveBeenCalledWith('playback.delivery.deficit', expect.objectContaining({ contentId: 'plex:41' }));
    expect(logger.info).toHaveBeenCalledWith('playback.quality.step', expect.objectContaining({ from: '1080', to: '720' }));
  });

  it('off holds', async () => {
    const { useCase } = setup();
    const r = await useCase.execute({ contentId: 'plex:41', autoAdjust: 'off', resolved: 'auto', current: '1080', evidence: stalling(1_000_000) });
    expect(r).toEqual({ action: 'hold', reason: 'auto-adjust-off' });
  });

  it('never below the floor (480)', async () => {
    const { useCase } = setup();
    const r = await useCase.execute({ contentId: 'plex:41', autoAdjust: 'down', resolved: 'auto', current: '480', evidence: stalling(1_000_000) });
    expect(r).toMatchObject({ action: 'hold', reason: 'at-floor' });
  });

  it('a quiet play holds', async () => {
    const { useCase } = setup();
    const r = await useCase.execute({ contentId: 'plex:41', current: '720', evidence: { atMs: 5_000_000, stalls: [], samples: [] } });
    expect(r.action).toBe('hold');
  });

  it('bad requests are validation errors', async () => {
    const { useCase } = setup();
    await expect(useCase.execute({ contentId: '', current: '720', evidence: { atMs: 1 } })).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(useCase.execute({ contentId: 'plex:1', current: 'huge', evidence: { atMs: 1 } })).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(useCase.execute({ contentId: 'plex:1', current: '720', autoAdjust: 'sometimes', evidence: { atMs: 1 } })).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(useCase.execute({ contentId: 'plex:1', current: '720' })).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(useCase.execute({ contentId: 'plex:1', current: '720', evidence: { atMs: 1, stalls: 'many' } })).rejects.toMatchObject({ name: 'ValidationError' });
  });
});
