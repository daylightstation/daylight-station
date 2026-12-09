/**
 * Keeps a remote-timeline item's live stream element playing.
 *
 * The stream relays whatever the phone plays (silence while it is paused), so
 * the element should simply play from mount to unmount. Four things get in the
 * way, each handled here and nowhere else:
 *
 * - Autoplay refused (`play()` rejects, e.g. NotAllowedError on a kiosk with
 *   no gesture yet): retry on a timer (2 s doubling to 30 s), once on the
 *   next pointerdown/keydown anywhere in the document, and when the page
 *   becomes visible. The first refusal is logged at warn.
 * - Something else pauses it: replay, but not while the page is hidden, and
 *   at most 3 times in 10 s; past that, log a pause fight and stand down until
 *   the element plays again, a transport command arrives, or the page turns
 *   visible.
 * - The stream errors or ends (the hub dropped it): reload the source with
 *   backoff (1 s doubling to 30 s).
 * - The renderer unmounts: a detached element never replays.
 *
 * It never pauses, seeks or times the element.
 */

export const PLAY_RETRY_BASE_MS = 2000;
export const PLAY_RETRY_MAX_MS = 30000;
export const STREAM_RELOAD_BASE_MS = 1000;
export const STREAM_RELOAD_MAX_MS = 30000;
export const PAUSE_FIGHT_MAX_REPLAYS = 3;
export const PAUSE_FIGHT_WINDOW_MS = 10000;

const GESTURE_OPTS = { capture: true };
const backoff = (base, max, attempt) => Math.min(max, base * (2 ** attempt));

export function createLiveStreamKeeper({
  el,
  doc = typeof document !== 'undefined' ? document : null,
  log = null,
  now = () => Date.now(),
  context = {},
} = {}) {
  let disposed = false;
  let pending = false;
  let playAttempt = 0;
  let playTimer = null;
  let refusalLogged = false;
  let gestureArmed = false;
  let reloadAttempt = 0;
  let reloadTimer = null;
  let replays = [];
  let fightSuspended = false;

  const hidden = () => doc?.hidden === true || doc?.visibilityState === 'hidden';
  const warn = (event, data) => log?.warn?.(event, { ...context, ...data });
  const info = (event, data) => log?.info?.(event, { ...context, ...data });
  const debug = (event, data) => log?.debug?.(event, { ...context, ...data });

  const onGesture = () => { disarmGesture(); tryPlay('gesture'); };
  function armGesture() {
    if (gestureArmed || !doc) return;
    gestureArmed = true;
    doc.addEventListener('pointerdown', onGesture, GESTURE_OPTS);
    doc.addEventListener('keydown', onGesture, GESTURE_OPTS);
  }
  function disarmGesture() {
    if (!gestureArmed || !doc) return;
    gestureArmed = false;
    doc.removeEventListener('pointerdown', onGesture, GESTURE_OPTS);
    doc.removeEventListener('keydown', onGesture, GESTURE_OPTS);
  }
  function clearPlayTimer() {
    if (playTimer) { clearTimeout(playTimer); playTimer = null; }
  }

  function refused(reason, error) {
    const data = { reason, name: error?.name || null, message: error?.message || null, attempt: playAttempt + 1 };
    if (!refusalLogged) { refusalLogged = true; warn('remote-stream.play-refused', data); }
    else debug('remote-stream.play-refused', data);
    armGesture();
    if (playTimer || disposed) return;
    const delay = backoff(PLAY_RETRY_BASE_MS, PLAY_RETRY_MAX_MS, playAttempt);
    playAttempt += 1;
    playTimer = setTimeout(() => { playTimer = null; tryPlay('retry'); }, delay);
  }

  function tryPlay(reason) {
    if (disposed || pending || !el || el.isConnected === false) return;
    if (hidden()) return;
    if (!el.paused) return;
    let result;
    try {
      result = el.play?.();
    } catch (error) {
      refused(reason, error);
      return;
    }
    if (result && typeof result.then === 'function') {
      pending = true;
      result.then(
        () => { pending = false; },
        (error) => { pending = false; if (!disposed) refused(reason, error); },
      );
    }
  }

  function standDownReset() {
    fightSuspended = false;
    replays = [];
  }

  const onPlaying = () => {
    // A play() promise some browsers never settle must not block retries.
    pending = false;
    playAttempt = 0;
    reloadAttempt = 0;
    clearPlayTimer();
    disarmGesture();
    standDownReset();
  };
  const onPause = () => {
    pending = false;
    if (disposed || hidden() || fightSuspended) return;
    const t = now();
    replays = replays.filter((at) => t - at < PAUSE_FIGHT_WINDOW_MS);
    if (replays.length >= PAUSE_FIGHT_MAX_REPLAYS) {
      fightSuspended = true;
      warn('remote-stream.pause-fight', { replays: replays.length, windowMs: PAUSE_FIGHT_WINDOW_MS });
      return;
    }
    replays.push(t);
    tryPlay('pause');
  };
  const onCanPlay = () => { if (!fightSuspended) tryPlay('canplay'); };
  const scheduleReload = (reason) => {
    if (reloadTimer || disposed) return;
    const delay = backoff(STREAM_RELOAD_BASE_MS, STREAM_RELOAD_MAX_MS, reloadAttempt);
    reloadAttempt += 1;
    info('remote-stream.reload-scheduled', { reason, attempt: reloadAttempt, delayMs: delay });
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      if (disposed) return;
      try { el.load?.(); } catch { /* retried on the next error */ }
      tryPlay('reload');
    }, delay);
  };
  const onError = () => scheduleReload('error');
  const onEnded = () => scheduleReload('ended');
  const onVisibility = () => {
    if (hidden()) return;
    standDownReset();
    tryPlay('visible');
  };

  el?.addEventListener('playing', onPlaying);
  el?.addEventListener('pause', onPause);
  el?.addEventListener('canplay', onCanPlay);
  el?.addEventListener('error', onError);
  el?.addEventListener('ended', onEnded);
  doc?.addEventListener('visibilitychange', onVisibility);
  tryPlay('mount');

  return {
    /** A transport command: whatever stood the keeper down, try again now. */
    resume(reason = 'command') {
      standDownReset();
      tryPlay(reason);
    },
    dispose() {
      disposed = true;
      clearPlayTimer();
      if (reloadTimer) { clearTimeout(reloadTimer); reloadTimer = null; }
      disarmGesture();
      el?.removeEventListener('playing', onPlaying);
      el?.removeEventListener('pause', onPause);
      el?.removeEventListener('canplay', onCanPlay);
      el?.removeEventListener('error', onError);
      el?.removeEventListener('ended', onEnded);
      doc?.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
