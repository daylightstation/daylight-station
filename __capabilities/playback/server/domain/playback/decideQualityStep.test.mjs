// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { normalizeQualityLadder } from '#shared/contracts/media/qualityLadder.mjs';
import { decideQualityStep, AUTO_ADJUST_MODES } from './decideQualityStep.mjs';

const policy = normalizeQualityLadder({ enabled: true });
const OPTIONS = ['1080', '720', '480', '360', '240', 'audio'];
const NOW = 300_000;
/** Three starved stalls in the last minute, delivery at 0.5x. */
const starving = { stalls: [250_000, 270_000, 290_000].map((atMs) => ({ atMs, bufferAheadSec: 0, growthRate: 0.5 })), samples: [], playbackRate: 1 };
const calm = { stalls: [], samples: [], playbackRate: 1, stableSinceMs: 0 };
const base = { autoAdjust: 'down', resolved: '1080', current: '1080', options: OPTIONS, evidence: starving, steps: [], now: NOW, policy };

describe('decideQualityStep', () => {
  it('knows the three modes', () => {
    expect(AUTO_ADJUST_MODES).toEqual(['off', 'down', 'both']);
  });

  it('off holds', () => {
    expect(decideQualityStep({ ...base, autoAdjust: 'off' })).toEqual({ action: 'hold', reason: 'auto-adjust-off' });
  });

  it('an unknown mode is down (the default)', () => {
    expect(decideQualityStep({ ...base, autoAdjust: 'sideways' })).toMatchObject({ action: 'step', to: '720' });
  });

  it('down: a deficit steps to the next announced rung below', () => {
    expect(decideQualityStep(base)).toEqual({ action: 'step', to: '720', direction: 'down', reason: 'delivery-below-realtime' });
    expect(decideQualityStep({ ...base, options: ['1080', '480', 'audio'] }).to).toBe('480');
  });

  it('down: judges the deficit at the playback rate', () => {
    const atRate = { ...starving, stalls: starving.stalls.map((s) => ({ ...s, growthRate: 1.2 })) };
    expect(decideQualityStep({ ...base, evidence: { ...atRate, playbackRate: 1 } })).toMatchObject({ action: 'hold', reason: 'keeping-up' });
    expect(decideQualityStep({ ...base, evidence: { ...atRate, playbackRate: 2 } })).toMatchObject({ action: 'step', to: '720' });
  });

  it('down: a drain steps too', () => {
    const samples = [];
    for (let t = 0; t <= 24_000; t += 2000) samples.push({ atMs: NOW - 24_000 + t, bufferAheadSec: 30 - (25 * t) / 24_000, playing: true });
    expect(decideQualityStep({ ...base, evidence: { stalls: [], samples, playbackRate: 2 } }))
      .toEqual({ action: 'step', to: '720', direction: 'down', reason: 'buffer-draining' });
  });

  it('never goes below the floor (480), and never to audio', () => {
    expect(decideQualityStep({ ...base, current: '480' })).toEqual({ action: 'hold', reason: 'at-floor' });
    expect(decideQualityStep({ ...base, current: '720', options: ['720', '360', '240', 'audio'] })).toEqual({ action: 'hold', reason: 'at-floor' });
  });

  it('a resolved quality below the floor is the floor', () => {
    expect(decideQualityStep({ ...base, resolved: '360', current: '360' })).toEqual({ action: 'hold', reason: 'at-floor' });
    expect(decideQualityStep({ ...base, resolved: '240', current: '360' })).toMatchObject({ action: 'step', to: '240' });
  });

  it('audio and an unknown rung hold', () => {
    expect(decideQualityStep({ ...base, current: 'audio' })).toEqual({ action: 'hold', reason: 'audio' });
    expect(decideQualityStep({ ...base, current: 'auto' })).toEqual({ action: 'hold', reason: 'unknown-rung' });
  });

  it('down never steps up', () => {
    expect(decideQualityStep({ ...base, current: '480', evidence: calm })).toMatchObject({ action: 'hold', reason: 'too-few-stalls' });
  });

  it('both: steps up toward resolved when delivery is calm', () => {
    expect(decideQualityStep({ ...base, autoAdjust: 'both', current: '480', evidence: calm }))
      .toEqual({ action: 'step', to: '720', direction: 'up', reason: 'raise' });
    expect(decideQualityStep({ ...base, autoAdjust: 'both', resolved: '720', current: '720', evidence: calm }))
      .toEqual({ action: 'hold', reason: 'at-resolved' });
  });

  it('the step cap and the dwell bound it', () => {
    const two = [{ atMs: 10_000, to: '720' }, { atMs: 100_000, to: '480' }];
    expect(decideQualityStep({ ...base, current: '720', steps: two })).toEqual({ action: 'hold', reason: 'step-cap' });
    expect(decideQualityStep({ ...base, steps: [{ atMs: NOW - 10_000 }] })).toMatchObject({ action: 'hold', reason: 'dwell', retryInMs: 35_000 });
  });

  it('only stalls since the last step count', () => {
    expect(decideQualityStep({ ...base, steps: [{ atMs: 255_000 }] })).toMatchObject({ action: 'hold', reason: 'too-few-stalls' });
  });
});
