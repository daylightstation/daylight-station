import { describe, it, expect } from 'vitest';
import { toTakeEvent, takeDuration, noteOnCount, closeOpenNotes, takeToRows, rowsToTake } from './studioRecording.js';

describe('toTakeEvent', () => {
  it('rebases absolute time to a relative offset', () => {
    expect(toTakeEvent({ type: 'note_on', note: 60, velocity: 90, time: 10_500 }, 10_000)).toEqual({
      t: 500, type: 'note_on', note: 60, velocity: 90,
    });
  });
  it('clamps negative offsets to 0 and defaults velocity', () => {
    expect(toTakeEvent({ type: 'note_off', note: 60, time: 9_000 }, 10_000)).toEqual({
      t: 0, type: 'note_off', note: 60, velocity: 0,
    });
  });
});

describe('takeDuration', () => {
  it('is the largest event offset', () => {
    expect(takeDuration([{ t: 0 }, { t: 1200 }, { t: 300 }])).toBe(1200);
  });
  it('is 0 for an empty take', () => {
    expect(takeDuration([])).toBe(0);
  });
});

describe('noteOnCount', () => {
  it('counts only note_on events', () => {
    expect(noteOnCount([
      { type: 'note_on', note: 60 }, { type: 'note_off', note: 60 },
      { type: 'note_on', note: 64 }, { type: 'note_off', note: 64 },
    ])).toBe(2);
  });
  it('is 0 for an empty take', () => {
    expect(noteOnCount([])).toBe(0);
  });
});

describe('closeOpenNotes', () => {
  it('appends note_off for notes still held at stop', () => {
    const events = [
      { t: 0, type: 'note_on', note: 60, velocity: 90 },
      { t: 100, type: 'note_on', note: 64, velocity: 90 },
      { t: 200, type: 'note_off', note: 60, velocity: 0 },
    ];
    const closed = closeOpenNotes(events, 800);
    // 64 was never released → a synthetic note_off at stop time is added.
    expect(closed).toHaveLength(4);
    expect(closed[3]).toEqual({ t: 800, type: 'note_off', note: 64, velocity: 0 });
  });
  it('returns the same events when nothing is held', () => {
    const events = [
      { t: 0, type: 'note_on', note: 60, velocity: 90 },
      { t: 200, type: 'note_off', note: 60, velocity: 0 },
    ];
    expect(closeOpenNotes(events, 800)).toBe(events);
  });
});

describe('take v2 rows', () => {
  it('turns a v1 take into sequencer rows, note-on velocity 0 as a note-off', () => {
    const rows = takeToRows([
      { t: 500, type: 'note_off', note: 60, velocity: 0 },
      { t: 0, type: 'note_on', note: 60, velocity: 80 },
      { t: 500, type: 'note_on', note: 62, velocity: 0 },
    ]);
    expect(rows).toEqual([[0, 0x90, 60, 80], [500, 0x80, 60, 0], [500, 0x80, 62, 0]]);
  });

  it('keeps the pedal and the channel', () => {
    const rows = takeToRows([{ t: 10.4, type: 'cc', controller: 64, value: 127, ch: 2 }]);
    expect(rows).toEqual([[10, 0xb2, 64, 127]]);
  });

  it('keeps recorded order within one tick', () => {
    const rows = takeToRows([
      { t: 100, type: 'note_on', note: 64, velocity: 70 },
      { t: 100, type: 'note_off', note: 64, velocity: 0 },
    ]);
    expect(rows.map((r) => r[1])).toEqual([0x90, 0x80]);
  });

  it('turns recorder rows into take events and back', () => {
    const rows = [[0, 0xb0, 64, 127], [5, 0x90, 60, 80], [7, 0xc0, 5], [300, 0x90, 60, 0], [400, 0xb0, 64, 0]];
    const events = rowsToTake(rows);
    expect(events).toEqual([
      { t: 0, type: 'cc', controller: 64, value: 127, ch: 0 },
      { t: 5, type: 'note_on', note: 60, velocity: 80, ch: 0 },
      { t: 300, type: 'note_off', note: 60, velocity: 0, ch: 0 },
      { t: 400, type: 'cc', controller: 64, value: 0, ch: 0 },
    ]);
    expect(takeToRows(events)).toEqual([[0, 0xb0, 64, 127], [5, 0x90, 60, 80], [300, 0x80, 60, 0], [400, 0xb0, 64, 0]]);
    expect(noteOnCount(events)).toBe(1);
  });
});
