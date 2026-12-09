/**
 * speak(text) — say a line in the household voice.
 *
 * Plays `/api/v1/speech/clip?text=…` (a kept clip, made on the server). When
 * the server has no voice (503) or the clip cannot play, it falls back to the
 * device's own `speechSynthesis`, where the device has one. A newer line
 * stops the one still playing. Never throws.
 *
 * Resolves the outcome: 'played' | 'device' (spoken by the device's voice) |
 * 'silent' (nothing could speak) | 'stopped' (a newer line took over).
 *
 * Reference: __docs/reference/speech/README.md.
 */
import getLogger from '../../../frontend/src/lib/logging/Logger.js';

export const SPEECH_CLIP_PATH = '/api/v1/speech/clip';

let current = null;
let logger = null;
const log = () => {
  if (!logger) {
    try { logger = getLogger().child({ component: 'speech' }); } catch { logger = { info() {}, warn() {} }; }
  }
  return logger;
};

/** The URL of the clip for a line. */
export function clipUrl(text, base = SPEECH_CLIP_PATH) {
  return `${base}?text=${encodeURIComponent(text)}`;
}

/** Stop whatever line is playing. */
export function stopSpeaking() {
  const playing = current;
  current = null;
  playing?.stop();
}

function deviceVoice(text, synth) {
  try {
    if (!synth || typeof globalThis.SpeechSynthesisUtterance !== 'function') return false;
    synth.cancel();
    synth.speak(new globalThis.SpeechSynthesisUtterance(text));
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} text
 * @param {object} [options]
 * @param {typeof Audio} [options.AudioCtor] test seam
 * @param {SpeechSynthesis|null} [options.synth] test seam
 * @param {(el: HTMLAudioElement) => (() => void)|void} [options.bindElement] lets a caller apply its own volume
 * @param {string} [options.source] who asked, for the log
 * @returns {Promise<'played'|'device'|'silent'|'stopped'>}
 */
export function speak(text, { AudioCtor = globalThis.Audio, synth = globalThis.speechSynthesis ?? null, bindElement = null, source = null } = {}) {
  const line = typeof text === 'string' ? text.trim() : '';
  if (!line) return Promise.resolve('silent');
  stopSpeaking();

  return new Promise((resolve) => {
    let settled = false;
    let unbind = null;
    let el = null;
    const handle = {
      stop: () => {
        try { el?.pause(); } catch { /* already gone */ }
        finish('stopped');
      },
    };
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      try { unbind?.(); } catch { /* ignore */ }
      if (current === handle) current = null;
      if (outcome !== 'stopped') log().info('speech.spoken', { outcome, chars: line.length, source });
      resolve(outcome);
    };
    const fallback = (reason) => {
      if (settled) return;
      const spoke = deviceVoice(line, synth);
      if (!spoke) log().warn('speech.unavailable', { reason, chars: line.length, source });
      finish(spoke ? 'device' : 'silent');
    };
    current = handle;

    if (typeof AudioCtor !== 'function') { fallback('no-audio'); return; }
    try {
      el = new AudioCtor(clipUrl(line));
      unbind = bindElement?.(el) ?? null;
      el.addEventListener('ended', () => finish('played'));
      el.addEventListener('error', () => fallback('clip-error'));
      const started = el.play();
      if (started && typeof started.catch === 'function') started.catch(() => fallback('play-refused'));
    } catch {
      fallback('clip-error');
    }
  });
}

export default speak;
