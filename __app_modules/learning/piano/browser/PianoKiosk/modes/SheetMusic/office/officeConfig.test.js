import { describe, expect, it } from 'vitest';
import { officePianoConfig } from './officeConfig.js';

describe('officePianoConfig — the office screen runs on its own click timing', () => {
  const shared = { timing: { clickLeadMs: 2 }, keyboard: { startNote: 21, endNote: 108 } };
  it('takes office.timing over the shared (tablet) calibration', () => {
    expect(officePianoConfig({ ...shared, office: { timing: { clickLeadMs: 100 } } }).timing.clickLeadMs).toBe(100);
  });
  it('keeps the shared value when the office has none', () => {
    expect(officePianoConfig(shared).timing.clickLeadMs).toBe(2);
    expect(officePianoConfig({ ...shared, office: {} }).timing.clickLeadMs).toBe(2);
  });
  it('an empty config still resolves (unmeasured)', () => {
    expect(officePianoConfig(null).timing.clickLeadMs).toBeNull();
  });
  it('still uses the office keyboard range when one is given', () => {
    const range = officePianoConfig(shared, { keyboard: { startNote: 48, endNote: 72 } }).keyboard;
    expect(range).toEqual({ startNote: 48, endNote: 72 });
  });
});
