import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useMediaKeyboardHandler } from '../../player-support/useMediaKeyboardHandler.js';
import { useScreenVolume } from '../../../../../frontend/src/lib/volume/ScreenVolumeContext.js';
import { getLogger } from '../../../../../frontend/src/lib/logging/Logger.js';
import { getProgressPercent } from '../lib/helpers.js';
import { seekCommandFor } from '../lib/remoteTimeline.js';
import { useRemoteTimeline } from './useRemoteTimeline.js';

const log = () => getLogger().child({ component: 'useRemoteMediaController' });

// Backoff for reloading the live stream after it errors or ends (hub dropped).
export const STREAM_RETRY_BASE_MS = 1000;
export const STREAM_RETRY_MAX_MS = 30000;

let _remoteTokenSeq = 0;
const IDLE_STALL = Object.freeze({ status: 'idle', strategy: null, attempts: 0 });

/**
 * The controller for a remote-timeline item (`metadata.timeline === 'remote'`).
 *
 * It answers the same contract AudioPlayer reads from useCommonMediaController,
 * but every number comes from the remote timeline (useRemoteTimeline) and every
 * transport verb becomes a phone command:
 *
 *   play / pause / toggle  -> command play / pause
 *   seek / seekRelative    -> one `next` (+15 s) or `previous` (-15 s)
 *   stop                   -> command pause
 *
 * The local <audio> only carries the live stream. It is played on mount and
 * kept playing; it is never paused, seeked or timed here, and none of the
 * start-time, resume, stall or remount machinery runs for it. If the stream
 * errors or ends it is reloaded with backoff — not a Player-level recovery.
 * No play/log write is made: the item is not resumable.
 */
export function useRemoteMediaController({
  meta,
  volume,
  onClear = () => {},
  onManualEnd = () => {},
  cycleThroughClasses,
  playbackKeys,
  queuePosition,
  ignoreKeys,
  onProgress,
  onMediaRef,
  onController,
}) {
  const { effectiveMaster: masterVolume } = useScreenVolume();
  const timeline = useRemoteTimeline(meta);
  const { seconds, duration, isPaused, send, readSeconds } = timeline;
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  const containerRef = useRef(null);
  const getContainerEl = useCallback(() => containerRef.current, []);
  const getMediaEl = useCallback(() => containerRef.current, []);

  // --- the live stream: play it, keep it playing, reload it if it dies ---
  const retryRef = useRef({ attempt: 0, timer: null, disposed: false });
  const keepPlaying = useCallback((reason) => {
    const el = getMediaEl();
    // A detached element (the renderer unmounting) must stay silent.
    if (!el || !el.paused || el.isConnected === false || retryRef.current.disposed) return;
    try {
      const p = el.play?.();
      if (p && typeof p.catch === 'function') {
        p.catch((error) => log().debug('remote-stream.play-refused', { reason, name: error?.name || null }));
      }
    } catch { /* the next event retries */ }
  }, [getMediaEl]);

  useEffect(() => {
    const el = getMediaEl();
    if (!el) return undefined;
    const retry = retryRef.current;
    retry.disposed = false;
    const scheduleReload = (reason) => {
      if (retry.timer) return;
      const delay = Math.min(STREAM_RETRY_MAX_MS, STREAM_RETRY_BASE_MS * (2 ** retry.attempt));
      retry.attempt += 1;
      log().info('remote-stream.reload-scheduled', { reason, attempt: retry.attempt, delayMs: delay, mediaKey: meta?.assetId || meta?.id || null });
      retry.timer = setTimeout(() => {
        retry.timer = null;
        try { el.load?.(); } catch { /* retried on the next error */ }
        keepPlaying('reload');
      }, delay);
    };
    const onPlaying = () => { retry.attempt = 0; };
    const onError = () => scheduleReload('error');
    const onEnded = () => scheduleReload('ended');
    // Nothing here pauses the stream; a pause that arrives anyway (a browser
    // policy, a stray caller) is undone, since pausing is the phone's job.
    const onPause = () => keepPlaying('pause');
    const onCanPlay = () => keepPlaying('canplay');
    el.addEventListener('playing', onPlaying);
    el.addEventListener('error', onError);
    el.addEventListener('ended', onEnded);
    el.addEventListener('pause', onPause);
    el.addEventListener('canplay', onCanPlay);
    keepPlaying('mount');
    return () => {
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('error', onError);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('canplay', onCanPlay);
      retry.disposed = true;
      if (retry.timer) { clearTimeout(retry.timer); retry.timer = null; }
    };
  }, [getMediaEl, keepPlaying, meta?.assetId, meta?.id, meta?.mediaUrl]);

  // Same volume as any other audio on this screen: item/owner volume x master.
  useEffect(() => {
    const el = getMediaEl();
    if (!el) return;
    let processed = parseFloat(volume ?? 100);
    if (!Number.isFinite(processed)) processed = 100;
    if (processed > 1) processed /= 100;
    try { el.volume = Math.min(1, Math.max(0, Math.min(1, Math.max(0, processed)) * masterVolume)); } catch { /* not ready */ }
  }, [getMediaEl, volume, masterVolume]);

  // --- the transport seam: every verb is a phone command ---
  const transport = useMemo(() => {
    const now = () => timelineRef.current;
    const step = (deltaSeconds) => {
      const command = seekCommandFor(deltaSeconds);
      if (!command) return readSeconds();
      send(command);
      return readSeconds();
    };
    return {
      remoteTimeline: true,
      play: () => { keepPlaying('command-play'); return send('play'); },
      pause: () => send('pause'),
      toggle: () => {
        if (now().isPaused) { keepPlaying('command-play'); return send('play'); }
        return send('pause');
      },
      stop: () => send('pause'),
      seek: (targetSeconds) => (Number.isFinite(targetSeconds) ? step(targetSeconds - readSeconds()) : null),
      seekRelative: (deltaSeconds) => step(deltaSeconds),
      getCurrentTime: () => readSeconds(),
      getDuration: () => now().duration,
      getPlaybackState: () => {
        const t = now();
        return { isPaused: t.isPaused, paused: t.isPaused, isEnded: t.ended, currentTime: readSeconds(), duration: t.duration };
      },
      getMediaEl,
    };
  }, [send, readSeconds, keepPlaying, getMediaEl]);

  useMediaKeyboardHandler({
    getMediaEl,
    controller: transport,
    isPaused,
    onEnd: onManualEnd,
    onClear,
    cycleThroughClasses,
    playbackKeys,
    queuePosition,
    ignoreKeys,
    meta,
    // No `type`: a keyboard skip must not write a play/log for this item.
    type: null,
    assetId: meta?.assetId || meta?.id || null,
    isVideo: false,
    // The timeline moves itself (optimistically) when the command is sent.
    setCurrentTime: () => {},
  });

  const rendererTokenRef = useRef(null);
  useEffect(() => {
    const el = getMediaEl();
    if (!el || typeof onMediaRef !== 'function') return;
    const resolvedContentId = meta?.contentId ?? meta?.id ?? null;
    const existing = rendererTokenRef.current;
    const rendererToken = existing && existing.node === el && existing.resolvedContentId === resolvedContentId
      ? existing
      : Object.freeze({ tokenId: `remote-renderer-node-${++_remoteTokenSeq}`, operationId: null, rendererMountId: null, node: el, resolvedContentId });
    rendererTokenRef.current = rendererToken;
    onMediaRef(el, { contentId: resolvedContentId, rendererToken });
  }, [getMediaEl, onMediaRef, meta?.contentId, meta?.id]);

  // Registered after the node, as useCommonMediaController does: Player
  // admits a controller against the node registration it already holds.
  // Player.jsx's transport (play/pause/toggle/seek/stop from screens, remotes
  // and keys) reaches the item through this registration.
  useEffect(() => {
    if (typeof onController !== 'function') return undefined;
    const release = onController({
      ...transport,
      stallState: IDLE_STALL,
      readStallState: () => IDLE_STALL,
      elementKey: 0,
    });
    return typeof release === 'function' ? release : undefined;
  }, [onController, transport]);

  // Progress, from the timeline, on every tick (and on pause/resume).
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  useEffect(() => {
    const publish = onProgressRef.current;
    if (typeof publish !== 'function') return;
    publish({
      currentTime: seconds,
      contentSeconds: seconds,
      nativeSeconds: getMediaEl()?.currentTime ?? null,
      duration,
      paused: isPaused,
      media: meta,
      percent: getProgressPercent(seconds, duration),
      stalled: false,
      isSeeking: false,
      playing: !isPaused,
      seekIntent: null,
      lastStrategy: null,
      stallState: IDLE_STALL,
    });
  }, [seconds, duration, isPaused]); // eslint-disable-line react-hooks/exhaustive-deps

  // A Player renderer boundary (restart, resume target) has nothing to do here:
  // the phone owns the position.
  const beginMountedPlaybackOperation = useCallback(() => ({ ok: false, code: 'REMOTE_TIMELINE' }), []);
  const cancelMountedPlaybackOperation = useCallback(() => false, []);
  const handleProgressClick = useCallback(() => {}, []);

  return {
    containerRef,
    seconds,
    duration,
    percent: getProgressPercent(seconds, duration),
    isPaused,
    isStalled: false,
    isSeeking: false,
    stallState: IDLE_STALL,
    elementKey: 0,
    handleProgressClick,
    getMediaEl,
    getContainerEl,
    beginMountedPlaybackOperation,
    cancelMountedPlaybackOperation,
    track: timeline.track,
    transport,
  };
}
