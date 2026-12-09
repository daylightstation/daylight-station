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
/** A new line can take a few seconds to make; past this it would talk over whatever came next. */
export const START_TIMEOUT_MS = 8000;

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
 * @param {number} [options.delayMs] start this long from now; `stopSpeaking()` cancels a line still waiting
 * @param {number} [options.startTimeoutMs] a clip not playing by then is abandoned (a late voice is worse than none)
 * @returns {Promise<'played'|'device'|'silent'|'stopped'>}
 */
export function speak(text, {
  AudioCtor = globalThis.Audio, synth = globalThis.speechSynthesis ?? null, bindElement = null, source = null,
  delayMs = 0, startTimeoutMs = START_TIMEOUT_MS,
} = {}) {
  const line = typeof text === 'string' ? text.trim() : '';
  if (!line) return Promise.resolve('silent');
  stopSpeaking();

  return new Promise((resolve) => {
    let settled = false;
    let unbind = null;
    let el = null;
    let waitTimer = null;
    let startTimer = null;
    const handle = {
      stop: () => {
        try { el?.pause(); } catch { /* already gone */ }
        finish('stopped');
      },
    };
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(waitTimer);
      clearTimeout(startTimer);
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

    const start = () => {
      if (settled) return;
      if (typeof AudioCtor !== 'function') { fallback('no-audio'); return; }
      try {
        el = new AudioCtor(clipUrl(line));
        unbind = bindElement?.(el) ?? null;
        el.addEventListener('playing', () => clearTimeout(startTimer));
        el.addEventListener('ended', () => finish('played'));
        el.addEventListener('error', () => fallback('clip-error'));
        startTimer = setTimeout(() => {
          try { el.pause(); } catch { /* ignore */ }
          fallback('clip-slow');
        }, startTimeoutMs);
        const started = el.play();
        if (started && typeof started.catch === 'function') started.catch(() => fallback('play-refused'));
      } catch {
        fallback('clip-error');
      }
    };
    if (delayMs > 0) waitTimer = setTimeout(start, delayMs);
    else start();
  });
}

export default speak;
