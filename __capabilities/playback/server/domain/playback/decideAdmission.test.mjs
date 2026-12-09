// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_ADMISSION, admissionApplies, decideAdmission, normalizeAdmission } from './decideAdmission.mjs';
import { normalizeQualityLadder } from '#shared/contracts/media/qualityLadder.mjs';

const policy = normalizeQualityLadder({ enabled: true });
const video = { policy, admission: normalizeAdmission({ enabled: true }), expectedConversion: 'video' };

describe('normalizeAdmission', () => {
  it('defaults: on, the fourth encode and 1.5 load per core start lower', () => {
    expect(normalizeAdmission(undefined)).toEqual({ enabled: false, busyEncodes: 3, busyLoadPerCore: 1.5 });
    expect(normalizeAdmission({ enabled: true }).enabled).toBe(true);
  });
  it('reads snake_case and keeps defaults for malformed fields', () => {
    expect(normalizeAdmission({ enabled: false, busy_encodes: 2, busy_load_per_core: 2.5 }))
      .toEqual({ enabled: false, busyEncodes: 2, busyLoadPerCore: 2.5 });
    expect(normalizeAdmission({ enabled: 'no', busy_encodes: -1, busy_load_per_core: 'x' })).toEqual(DEFAULT_ADMISSION);
  });
});

describe('admissionApplies', () => {
  it('only for an expected video encode with no explicit quality, while the ladder is on', () => {
    expect(admissionApplies(video)).toEqual({ applies: true, reason: null });
    expect(admissionApplies({ ...video, policy: normalizeQualityLadder(null) }).reason).toBe('disabled');
    expect(admissionApplies({ ...video, admission: normalizeAdmission({ enabled: false }) }).reason).toBe('admission-off');
    expect(admissionApplies({ ...video, quality: { maxResolution: '1080' } }).reason).toBe('explicit-quality');
    expect(admissionApplies({ ...video, quality: { adaptive: false } }).reason).toBe('explicit-quality');
    expect(admissionApplies({ ...video, expectedConversion: 'remux' }).reason).toBe('no-video-encode');
    expect(admissionApplies({ ...video, expectedConversion: 'none' }).reason).toBe('no-video-encode');
    expect(admissionApplies({ ...video, expectedConversion: null }).reason).toBe('no-video-encode');
  });
});

describe('decideAdmission', () => {
  it('starts at the top rung while the encoder has room', () => {
    expect(decideAdmission({ ...video, load: { activeEncodes: 2, loadPerCore: 0.8 } }))
      .toEqual({ ceiling: null, reason: 'capacity-ok', busy: [] });
  });

  it('starts the fourth concurrent encode one rung lower, never refused', () => {
    expect(decideAdmission({ ...video, load: { activeEncodes: 3, loadPerCore: 0.8 } }))
      .toEqual({ ceiling: { maxResolution: '720', maxVideoBitrate: 4000 }, reason: 'busy', busy: ['encodes'] });
  });

  it('a loaded host is a start hint: one rung lower', () => {
    expect(decideAdmission({ ...video, load: { activeEncodes: 0, loadPerCore: 1.5 } }).ceiling)
      .toEqual({ maxResolution: '720', maxVideoBitrate: 4000 });
  });

  it('the 2026-11-27 host (load 33 on 16 cores, three encodes) starts two rungs lower', () => {
    expect(decideAdmission({ ...video, load: { activeEncodes: 3, loadPerCore: 33 / 16 } }))
      .toEqual({ ceiling: { maxResolution: '480', maxVideoBitrate: 2000 }, reason: 'busy', busy: ['encodes', 'host-load'] });
  });

  it('steps from a remembered start rung, and holds at the floor', () => {
    const remembered = { maxResolution: '720', maxVideoBitrate: 4000 };
    expect(decideAdmission({ ...video, startCeiling: remembered, load: { activeEncodes: 3, loadPerCore: null } }).ceiling)
      .toEqual({ maxResolution: '480', maxVideoBitrate: 2000 });
    expect(decideAdmission({ ...video, startCeiling: { maxResolution: '480', maxVideoBitrate: 2000 }, load: { activeEncodes: 5 } }))
      .toEqual({ ceiling: null, reason: 'at-floor', busy: ['encodes'] });
  });

  it('keeps a remembered lower bitrate', () => {
    const linkStep = { maxResolution: '1080', maxVideoBitrate: 4000 };
    expect(decideAdmission({ ...video, startCeiling: linkStep, load: { activeEncodes: 3 } }).ceiling)
      .toEqual({ maxResolution: '720', maxVideoBitrate: 4000 });
  });

  it('respects a household floor and rung table', () => {
    const custom = normalizeQualityLadder({ enabled: true, floor: '720' });
    expect(decideAdmission({ policy: custom, admission: video.admission, expectedConversion: 'video', load: { activeEncodes: 9, loadPerCore: 9 } }).ceiling)
      .toEqual({ maxResolution: '720', maxVideoBitrate: 4000 });
  });

  it('unknown load changes nothing', () => {
    expect(decideAdmission({ ...video, load: { activeEncodes: null, loadPerCore: null } }))
      .toEqual({ ceiling: null, reason: 'load-unknown', busy: [] });
    expect(decideAdmission({ ...video, load: undefined }).reason).toBe('load-unknown');
  });

  it('a direct play or remux is never lowered, however busy', () => {
    expect(decideAdmission({ ...video, expectedConversion: 'remux', load: { activeEncodes: 9, loadPerCore: 9 } }))
      .toEqual({ ceiling: null, reason: 'no-video-encode', busy: [] });
  });
});
