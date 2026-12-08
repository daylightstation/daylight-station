// officeConfig.js — the piano config the office screen's Sheet Music runs on.
//
// The office resolves the household's shared piano config (there is one piano in
// `pianos`, the tablet's), then swaps in what is the office's own:
//   - keyboard: the office board's range (the exit gesture and key hints read it);
//   - timing:   `office.timing` from the piano config, over the shared block.
//
// Timing is per screen because the click's latency is: the shared
// `timing.clickLeadMs` is the tablet's calibration (2 ms), and the office plays
// its click through the TV's HDMI audio, which the browser does not report.
// Running on the tablet's value, office takes landed ~100 ms late against the
// same children's tablet takes (2026-12-01..07). With no `office.timing` the
// shared value stands, as before.

import { resolvePianoConfig } from '../../../pianoConfigModel.js';
import { resolveBoardRange } from '../../../../noteUtils.js';

export function officePianoConfig(appConfig, { timezone = null, keyboard = null } = {}) {
  const raw = appConfig ?? {};
  const resolved = resolvePianoConfig(raw, 'default', { timezone });
  const officeTiming = raw.office?.timing && typeof raw.office.timing === 'object' ? raw.office.timing : null;
  return {
    ...resolved,
    keyboard: resolveBoardRange(keyboard ?? resolved.keyboard),
    ...(officeTiming ? { timing: { ...resolved.timing, ...officeTiming } } : {}),
  };
}
