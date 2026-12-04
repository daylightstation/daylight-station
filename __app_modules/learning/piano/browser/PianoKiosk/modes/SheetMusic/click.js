// click.js — a tiny WebAudio metronome blip. Import-safe (no AudioContext at
// module load; created lazily on first playClick). No-ops where WebAudio is
// unavailable (SSR / jsdom test env), so importers never crash.

let ctx = null;

function audioContext() {
  if (ctx) return ctx;
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

export { audioContext };

// THE WAKE HUM. On the office screen audio goes out over HDMI, which sleeps in silence and swallows the
// first metronome click. A low hum for the one count before it wakes the link. Tune by ear.
export const HUM_HZ = 110;
export const HUM_GAIN = 0.04;
export const HUM_FADE_S = 0.05;
/** Ramp-down when a sounding hum is cancelled: a cut to zero pops. */
export const HUM_CANCEL_FADE_S = 0.01;
export const HUM_MIN_ROOM_S = 0.05;
/** No hum when a click sounds this close before the first one: the link is already awake. */
export const HUM_QUIET_S = 2;

// Each context's click times (sounded or booked), so a grid restarted mid-stream does not hum.
const clickTimes = new WeakMap();

function noteClick(ac, at) {
  const times = [...(clickTimes.get(ac) ?? []).filter((entry) => entry.at >= ac.currentTime - HUM_QUIET_S)];
  const entry = { at };
  clickTimes.set(ac, [...times, entry]);
  return entry;
}

/** A click silenced before it sounded woke nothing. */
function forgetClick(ac, entry) {
  if (entry.at > ac.currentTime) clickTimes.set(ac, (clickTimes.get(ac) ?? []).filter((other) => other !== entry));
}

/** A low sine from `from` to `to` (AudioContext seconds), faded at both ends. Returns { cancel() } or null. */
export function scheduleHumAt(ac, from, to) {
  try {
    const osc = ac.createOscillator();
    const gainNode = ac.createGain();
    const fade = Math.min(HUM_FADE_S, (to - from) / 2);
    osc.type = 'sine';
    osc.frequency.value = HUM_HZ;
    gainNode.gain.setValueAtTime(0, from);
    gainNode.gain.linearRampToValueAtTime(HUM_GAIN, from + fade);
    gainNode.gain.setValueAtTime(HUM_GAIN, to - fade);
    gainNode.gain.linearRampToValueAtTime(0, to);
    osc.connect(gainNode).connect(ac.destination);
    osc.start(from);
    osc.stop(to);
    return {
      cancel() {
        try {
          const now = ac.currentTime;
          const level = gainNode.gain.value; // read before the automation is dropped
          gainNode.gain.cancelScheduledValues(0);
          if (now <= from) { gainNode.gain.value = 0; osc.disconnect(); return; } // not sounding yet
          gainNode.gain.setValueAtTime(level, now);
          gainNode.gain.linearRampToValueAtTime(0, now + HUM_CANCEL_FADE_S);
          osc.stop(now + HUM_CANCEL_FADE_S);
        } catch { /* already gone */ }
      },
    };
  } catch { /* audio device gone — ignore */ }
  return null;
}

/**
 * Hum for the one count (`periodS`) before the click at `firstClick`, or as much of it as is left. Never
 * moves a click. Skipped with under HUM_MIN_ROOM_S of room, or after a recent click.
 */
export function scheduleWakeHum(ac, firstClick, periodS, { scheduleHum = scheduleHumAt } = {}) {
  const from = Math.max(ac.currentTime, firstClick - periodS);
  if (!(firstClick - from >= HUM_MIN_ROOM_S)) return null;
  const awake = (clickTimes.get(ac) ?? []).some(({ at }) => at >= firstClick - HUM_QUIET_S && at < firstClick - 1e-3);
  return awake ? null : scheduleHum(ac, from, firstClick);
}

/** Schedule the standard ~1kHz/40ms blip at an exact AudioContext time. */
export function scheduleBlipAt(ac, t, { accent = false, gain = 0.18 } = {}) {
  try {
    const osc = ac.createOscillator();
    const gainNode = ac.createGain();
    osc.type = 'square';
    osc.frequency.value = accent ? 1450 : 1000;
    gainNode.gain.setValueAtTime(accent ? (gain / 0.18) * 0.25 : gain, t);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + (accent ? 0.055 : 0.04));
    osc.connect(gainNode).connect(ac.destination);
    osc.start(t);
    osc.stop(t + (accent ? 0.06 : 0.045));
    const entry = noteClick(ac, t);
    // A handle to silence it before it sounds (clickScheduler.stop on a take's end).
    return { cancel() { try { forgetClick(ac, entry); gainNode.gain.cancelScheduledValues(0); gainNode.gain.value = 0; osc.disconnect(); } catch { /* already gone */ } } };
  } catch { /* audio device gone — ignore */ }
  return null;
}

/** Emit a short ~1kHz tick with a ~40ms decay envelope. Silent no-op if no WebAudio. */
export function playClick() {
  const ac = audioContext();
  if (!ac) return;
  try {
    if (ac.state === 'suspended') ac.resume();
    scheduleBlipAt(ac, ac.currentTime);
  } catch { /* audio device gone — ignore */ }
}

/**
 * Two clicks at one loudness, a beat apart: what the click-volume sheet sounds when a level is tapped,
 * so the choice is made by ear. Silent no-op if no WebAudio.
 */
export function playClickPair(gain, { gapS = 0.32 } = {}) {
  const ac = audioContext();
  if (!ac) return false;
  try {
    if (ac.state === 'suspended') ac.resume();
    const at = ac.currentTime + 0.02;
    scheduleBlipAt(ac, at, { gain });
    scheduleBlipAt(ac, at + gapS, { gain });
    return true;
  } catch { return false; }
}

export default playClick;
