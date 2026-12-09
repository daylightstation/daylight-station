import { useSchoolCommands } from '../../portal/useSchoolCommands.js';
import { noteKeyEvent } from './inputVia.js';
import { speak as speakLine, stopSpeaking } from '../../../../../../__capabilities/speech/browser/public.js';
import { bindMediaToMaster } from '../../../../../../frontend/src/lib/volume/bindMediaToMaster.js';

export function useProgramKeys(map, options = {}) {
  useSchoolCommands(Object.fromEntries(Object.entries(map).filter(([, action]) => typeof action === 'function').map(([key, action]) => [key, event => { noteKeyEvent(event); action(); }])), { ...options, allowInInput: key => key === 'tab' });
}
/**
 * Say a line in the household voice (the speech capability: a server clip,
 * else the device's own voice). The Portal has no voice of its own, so this
 * used to be silent there. At the panel's master volume. Never throws.
 */
export function speak(text, { delayMs = 0 } = {}) {
  if (!text) return;
  void speakLine(text, { bindElement: bindMediaToMaster, source: 'school', delayMs });
}

/** Stop any line being said (server clip or device voice): before the mic opens, and on leaving. */
export function hush() {
  stopSpeaking();
  try { window.speechSynthesis?.cancel(); } catch { /* optional browser facility */ }
}
