import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebSocketSubscription } from '../../../../../frontend/src/hooks/useWebSocket.js';
import { DaylightAPI } from '../../../../../frontend/src/lib/api.mjs';
import { getLogger } from '../../../../../frontend/src/lib/logging/Logger.js';
import {
  applyRemoteCommand,
  applyRemoteSnapshot,
  initialRemoteState,
  projectPositionMs,
  reduceRemoteMessage,
  remoteSourceId,
} from '../lib/remoteTimeline.js';

const logger = () => getLogger().child({ component: 'useRemoteTimeline' });
export const REMOTE_TICK_MS = 1000;
const TOPIC = 'intake:session';

/**
 * The timeline of an item played on another device (see remoteTimeline.js).
 * Seeds from the item's metadata, reads the session once on mount, then
 * follows `intake:session` pushes, projecting the position each second while
 * the phone plays. `send(command)` shows the command at once and posts it.
 *
 * @returns {{ seconds: number, duration: number, isPaused: boolean,
 *   transport: string, ended: boolean, track: object, send: Function }}
 */
export function useRemoteTimeline(media) {
  const sourceId = remoteSourceId(media);
  const [state, setState] = useState(() => initialRemoteState(media, Date.now()));
  const [now, setNow] = useState(() => Date.now());
  const stateRef = useRef(state);
  stateRef.current = state;

  // A different source (a new item in the same renderer) starts over.
  const seededForRef = useRef(sourceId);
  useEffect(() => {
    if (seededForRef.current === sourceId) return;
    seededForRef.current = sourceId;
    setState(initialRemoteState(media, Date.now()));
  }, [sourceId]); // eslint-disable-line react-hooks/exhaustive-deps

  // The play response may be older than the screen's mount (a queued item):
  // read the session once. 404 means the phone is idle.
  useEffect(() => {
    if (!sourceId) return undefined;
    let cancelled = false;
    DaylightAPI(`api/v1/intake/${encodeURIComponent(sourceId)}`)
      .then((body) => {
        if (cancelled || !body?.session) return;
        setState((prev) => applyRemoteSnapshot(prev, body.session, Date.now()));
      })
      .catch((error) => {
        if (cancelled) return;
        logger().debug('remote-timeline.initial-read-failed', { sourceId, message: error?.message || null });
      });
    return () => { cancelled = true; };
  }, [sourceId]);

  const onMessage = useCallback((message) => {
    if (message?.topic !== TOPIC) return;
    setState((prev) => reduceRemoteMessage(prev, message, Date.now()));
  }, []);
  useWebSocketSubscription(TOPIC, onMessage, [onMessage]);

  // Project forward while playing; a paused book needs no ticks.
  useEffect(() => {
    setNow(Date.now());
    if (state.transport !== 'playing') return undefined;
    const id = setInterval(() => setNow(Date.now()), REMOTE_TICK_MS);
    return () => clearInterval(id);
  }, [state.transport, state.anchorAt]);

  const send = useCallback((command) => {
    if (!sourceId || !command) return null;
    setState((prev) => applyRemoteCommand(prev, command, Date.now()));
    setNow(Date.now());
    return DaylightAPI(`api/v1/intake/${encodeURIComponent(sourceId)}/command`, { command }, 'POST')
      .catch((error) => {
        logger().warn('remote-timeline.command-failed', { sourceId, command, message: error?.message || null });
        return null;
      });
  }, [sourceId]);

  const readSeconds = useCallback(() => projectPositionMs(stateRef.current, Date.now()) / 1000, []);

  return {
    seconds: projectPositionMs(state, Math.max(now, state.anchorAt)) / 1000,
    duration: state.durationMs / 1000,
    isPaused: state.transport !== 'playing',
    transport: state.transport,
    ended: state.ended,
    track: state.track,
    send,
    readSeconds,
  };
}
