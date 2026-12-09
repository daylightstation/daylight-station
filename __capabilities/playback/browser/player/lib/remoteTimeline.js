/**
 * Remote timeline items: the position belongs to another device.
 *
 * A phone streaming to the playback hub is offered as `intake:<id>`. Its
 * `mediaUrl` is an endless live stream of whatever the phone plays (silence
 * while it is paused), so the local element's clock and its Infinity duration
 * say nothing about the book. The book's position, duration, transport and
 * track live in the item's metadata and in `intake:session` pushes. This
 * module folds those into one state and projects the position forward while
 * the phone plays. It is pure: the caller supplies `now` (its own clock, read
 * when a sample is RECEIVED; the backend's `sampledAt` is never compared with
 * it).
 */

export const REMOTE_SEEK_STEP_MS = 15000;

/**
 * True for a play response (`metadata.timeline === 'remote'`) and for a
 * session PlayableItem the bridge flagged (`remoteTimeline: true`).
 */
export function isRemoteTimeline(meta) {
  return meta?.metadata?.timeline === 'remote' || meta?.remoteTimeline === true;
}

/**
 * The local element's clock means nothing for this item: a live stream (only
 * an edge) or a remote timeline (an endless relay of another device). Such an
 * item takes no renderer boundary, start seek, restart or persisted position.
 * Display (duration, progress) is not covered: a remote timeline shows both.
 */
export function hasNoNativeTimeline(item) {
  return item?.isLive === true || isRemoteTimeline(item);
}

export function remoteSourceId(meta) {
  return meta?.metadata?.intakeId ?? null;
}

const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

const normalizeTransport = (value) => (value === 'playing' || value === 'paused' || value === 'stopped' ? value : 'paused');

/** The state an item starts with, read from its play response. */
export function initialRemoteState(meta, now) {
  const md = meta?.metadata || {};
  const durationMs = finiteOr(md.durationMs, Number.isFinite(meta?.duration) ? meta.duration * 1000 : 0);
  return {
    sourceId: md.intakeId ?? null,
    transport: normalizeTransport(md.playbackState),
    positionMs: Math.max(0, finiteOr(md.positionMs, 0)),
    durationMs: Math.max(0, durationMs),
    track: {
      title: meta?.title ?? null,
      artist: md.artist ?? meta?.artist ?? null,
      album: md.album ?? meta?.album ?? null,
    },
    anchorAt: now,
    ended: false,
  };
}

/** Position in ms at `now`: frozen unless playing, never past the end. */
export function projectPositionMs(state, now) {
  if (!state) return 0;
  let pos = state.positionMs;
  if (state.transport === 'playing') pos += Math.max(0, now - state.anchorAt);
  if (state.durationMs > 0) pos = Math.min(pos, state.durationMs);
  return Math.max(0, pos);
}

/** Fold one session snapshot (`GET /intake/:id` session or a pushed `data`). */
export function applyRemoteSnapshot(state, snapshot, now) {
  if (!snapshot || typeof snapshot !== 'object') return state;
  const track = snapshot.track || {};
  const durationMs = finiteOr(track.durationMs, state.durationMs);
  return {
    ...state,
    transport: normalizeTransport(snapshot.transport),
    positionMs: Math.max(0, finiteOr(snapshot.positionMs, projectPositionMs(state, now))),
    durationMs: Math.max(0, durationMs),
    track: {
      title: track.title ?? state.track.title,
      artist: track.artist ?? state.track.artist,
      album: track.album ?? state.track.album,
    },
    anchorAt: now,
    ended: false,
  };
}

/**
 * Fold an `intake:session` message (`{ type, data }`). Messages for another
 * source are ignored; `ended` leaves the item showing, stopped where it was.
 */
export function reduceRemoteMessage(state, message, now) {
  const type = message?.type;
  const data = message?.data;
  if (!data || (state.sourceId && data.sourceId !== state.sourceId)) return state;
  if (type === 'intake.session.ended') {
    return { ...state, positionMs: projectPositionMs(state, now), transport: 'stopped', anchorAt: now, ended: true };
  }
  if (type === 'intake.session.started' || type === 'intake.session.progressed' || type === 'intake.session.changed') {
    return applyRemoteSnapshot(state, data, now);
  }
  return state;
}

/** What a command will do, shown before the phone confirms it. */
export function applyRemoteCommand(state, command, now) {
  const pos = projectPositionMs(state, now);
  const clamp = (ms) => Math.max(0, state.durationMs > 0 ? Math.min(ms, state.durationMs) : ms);
  switch (command) {
    case 'play': return { ...state, positionMs: pos, transport: 'playing', anchorAt: now, ended: false };
    case 'pause': return { ...state, positionMs: pos, transport: 'paused', anchorAt: now };
    case 'stop': return { ...state, positionMs: pos, transport: 'stopped', anchorAt: now };
    case 'next': return { ...state, positionMs: clamp(pos + REMOTE_SEEK_STEP_MS), anchorAt: now };
    case 'previous': return { ...state, positionMs: clamp(pos - REMOTE_SEEK_STEP_MS), anchorAt: now };
    default: return state;
  }
}

/** One ±15 s step in the direction of a seek, or null for no movement. */
export function seekCommandFor(deltaSeconds) {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) return null;
  return deltaSeconds > 0 ? 'next' : 'previous';
}
