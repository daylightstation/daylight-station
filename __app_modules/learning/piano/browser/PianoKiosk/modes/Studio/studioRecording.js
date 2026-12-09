// Studio recording helpers — pure, testable.
//
// A "take" is an array of timestamped events relative to record start:
//   { t, type: 'note_on'|'note_off', note, velocity }
// suitable for replay via the MIDI-out scheduler (useWebMidiBLE.scheduleNotes).

/** Convert an absolute-time event ({type,note,velocity,time}) to a take event relative to t0. */
export function toTakeEvent(evt, t0) {
  return {
    t: Math.max(0, evt.time - t0),
    type: evt.type,
    note: evt.note,
    velocity: evt.velocity ?? 0,
  };
}

/** Duration of a take = the largest event offset (ms). */
export function takeDuration(events) {
  return events.reduce((max, e) => (e.t > max ? e.t : max), 0);
}

/** How many notes were played (note_on events) — for the review summary. */
export function noteOnCount(events) {
  return events.reduce((n, e) => (e.type === 'note_on' ? n + 1 : n), 0);
}

/**
 * Close any notes still held at stop time so playback doesn't leave hung notes.
 * Returns a new events array with synthetic note_off events appended at stopT.
 */
export function closeOpenNotes(events, stopT) {
  const open = new Map(); // note → true while held
  for (const e of events) {
    if (e.type === 'note_on') open.set(e.note, true);
    else if (e.type === 'note_off') open.delete(e.note);
  }
  if (open.size === 0) return events;
  const tail = [...open.keys()].map((note) => ({ t: stopT, type: 'note_off', note, velocity: 0 }));
  return [...events, ...tail];
}

// ── Take v2: the bridge recorder and sequencer ───────────────────────────────
//
// v2 adds controller events, so a take keeps its pedal:
//   { t, type: 'cc', controller, value, ch }
// and note events may carry `ch`. The app's recorder and sequencer speak rows,
// [t, status, d1, d2?] (d2 left out of a 2-byte message), which these convert.

export const TAKE_VERSION = 2;

/** Take events → sequencer rows, sorted by t (stable: recorded order within a tick). */
export function takeToRows(events) {
  const rows = [];
  for (const e of events || []) {
    const t = Math.max(0, Math.round(e.t ?? 0));
    const ch = Number.isInteger(e.ch) ? e.ch & 0x0f : 0;
    if (e.type === 'note_on' && (e.velocity ?? 0) > 0) rows.push([t, 0x90 | ch, e.note & 0x7f, e.velocity & 0x7f]);
    else if (e.type === 'note_on' || e.type === 'note_off') rows.push([t, 0x80 | ch, e.note & 0x7f, 0]);
    else if (e.type === 'cc') rows.push([t, 0xb0 | ch, e.controller & 0x7f, e.value & 0x7f]);
  }
  return rows
    .map((r, i) => [r, i])
    .sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1])
    .map(([r]) => r);
}

/**
 * Recorder rows → take events. Notes and controllers are kept; program changes,
 * pressure and pitch bend are dropped (the piano sends none a take needs).
 */
export function rowsToTake(rows) {
  const events = [];
  for (const r of rows || []) {
    const [t, status, d1, d2 = 0] = r;
    const type = status & 0xf0;
    const ch = status & 0x0f;
    if (type === 0x90 && d2 > 0) events.push({ t, type: 'note_on', note: d1, velocity: d2, ch });
    else if (type === 0x80 || type === 0x90) events.push({ t, type: 'note_off', note: d1, velocity: 0, ch });
    else if (type === 0xb0) events.push({ t, type: 'cc', controller: d1, value: d2, ch });
  }
  return events;
}
