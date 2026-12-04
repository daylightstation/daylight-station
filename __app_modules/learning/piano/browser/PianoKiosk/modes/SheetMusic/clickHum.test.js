import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { scheduleBlipAt, scheduleHumAt, scheduleWakeHum, HUM_HZ, HUM_GAIN } from './click.js';
import { createClickScheduler } from './clickScheduler.js';

/** An AudioContext that records what is asked of it. */
function audioCtx(currentTime = 10) {
  const made = [];
  const param = (log) => ({
    value: 0,
    setValueAtTime: (v, t) => log.push(['set', v, +t.toFixed(3)]),
    linearRampToValueAtTime: (v, t) => log.push(['lin', v, +t.toFixed(3)]),
    exponentialRampToValueAtTime: () => {},
    cancelScheduledValues: () => log.push(['cancel']),
  });
  return {
    currentTime, state: 'running', resume: vi.fn(), made, destination: {},
    createOscillator() {
      const osc = { frequency: {}, envelope: [], connect: (n) => n, disconnect: vi.fn(),
        start: vi.fn((t) => { osc.startedAt = +t.toFixed(3); }), stop: vi.fn((t) => { osc.stoppedAt = t == null ? 'now' : +t.toFixed(3); }) };
      made.push(osc);
      return osc;
    },
    createGain() {
      const envelope = made[made.length - 1].envelope;
      return { gain: param(envelope), connect: (n) => n };
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('scheduleHumAt', () => {
  it('is a low, quiet sine that fades in and out and ends at `to`', () => {
    const ac = audioCtx();
    expect(scheduleHumAt(ac, 10, 11)).toHaveProperty('cancel');
    const [osc] = ac.made;
    expect(osc.type).toBe('sine');
    expect(osc.frequency.value).toBe(HUM_HZ);
    expect(osc.startedAt).toBe(10);
    expect(osc.stoppedAt).toBe(11);
    expect(osc.envelope).toEqual([['set', 0, 10], ['lin', HUM_GAIN, 10.05], ['set', HUM_GAIN, 10.95], ['lin', 0, 11]]);
  });

  it('cancel() before it sounds drops it', () => {
    const ac = audioCtx(9);
    scheduleHumAt(ac, 10, 11).cancel();
    expect(ac.made[0].disconnect).toHaveBeenCalled();
  });

  it('cancel() while sounding ramps down over 10 ms and then stops, so it does not pop', () => {
    const ac = audioCtx(10);
    const handle = scheduleHumAt(ac, 10, 11);
    const [osc] = ac.made;
    ac.currentTime = 10.5;
    osc.envelope.length = 0;
    handle.cancel();
    expect(osc.envelope).toEqual([['cancel'], ['set', expect.any(Number), 10.5], ['lin', 0, 10.51]]);
    expect(osc.stoppedAt).toBe(10.51);
    expect(osc.disconnect).not.toHaveBeenCalled();
  });
});

describe('scheduleWakeHum', () => {
  const spy = () => vi.fn(() => ({ cancel() {} }));

  it('lasts one period before the first click, never starting in the past', () => {
    const hum = spy();
    scheduleWakeHum(audioCtx(10), 13, 1, { scheduleHum: hum });
    expect(hum.mock.calls[0].slice(1)).toEqual([12, 13]);
    scheduleWakeHum(audioCtx(10), 10.4, 1, { scheduleHum: hum });
    expect(hum.mock.calls[1].slice(1)).toEqual([10, 10.4]);
  });

  it('is skipped with under 50 ms of room', () => {
    const hum = spy();
    expect(scheduleWakeHum(audioCtx(10), 10.04, 1, { scheduleHum: hum })).toBeNull();
    expect(hum).not.toHaveBeenCalled();
  });

  it('is skipped when a click sounds within 2 s before the first one', () => {
    const ac = audioCtx(10);
    const hum = spy();
    scheduleBlipAt(ac, 10);
    scheduleWakeHum(ac, 11.9, 1, { scheduleHum: hum });
    expect(hum).not.toHaveBeenCalled();
    scheduleWakeHum(ac, 12.1, 1, { scheduleHum: hum });
    expect(hum).toHaveBeenCalledTimes(1);
  });

  it('a click cancelled before it sounded does not count', () => {
    const ac = audioCtx(10);
    const hum = spy();
    scheduleBlipAt(ac, 10.5).cancel();
    scheduleWakeHum(ac, 11, 1, { scheduleHum: hum });
    expect(hum).toHaveBeenCalledTimes(1);
  });

  it('a click cancelled after it sounded still counts', () => {
    const ac = audioCtx(10);
    const hum = spy();
    const handle = scheduleBlipAt(ac, 10);
    ac.currentTime = 10.5;
    handle.cancel();
    scheduleWakeHum(ac, 11, 1, { scheduleHum: hum });
    expect(hum).not.toHaveBeenCalled();
  });
});

describe('createClickScheduler wake hum', () => {
  const EPOCH = 1_000_000;
  function rig(ac = audioCtx(10), extra = {}) {
    const beats = [];
    const hums = [];
    const scheduler = createClickScheduler({
      getCtx: () => ac, now: () => EPOCH,
      scheduleBlip: (_a, t) => beats.push(+t.toFixed(3)),
      scheduleHum: (_a, from, to) => { const h = { from: +from.toFixed(3), to: +to.toFixed(3), cancel: vi.fn() }; hums.push(h); return h; },
      ...extra,
    });
    return { ac, beats, hums, scheduler };
  }

  it('hums once per start, ending at the first click, and not on later ticks', () => {
    const { ac, beats, hums, scheduler } = rig();
    scheduler.start(60, { anchorEpochMs: EPOCH + 1500 });
    expect(hums).toHaveLength(1);
    expect(hums[0]).toMatchObject({ from: 10.5, to: 11.5 });
    for (let i = 0; i < 30; i += 1) { ac.currentTime += 0.1; vi.advanceTimersByTime(100); }
    expect(beats.length).toBeGreaterThan(1);
    expect(beats[0]).toBe(11.5);
    expect(hums).toHaveLength(1);
    scheduler.stop();
  });

  it('a grid whose beat 0 is past hums from now to the first sounding click', () => {
    const { beats, hums, scheduler } = rig();
    scheduler.start(60, { anchorEpochMs: EPOCH - 100 });
    vi.advanceTimersByTime(0);
    expect(hums).toEqual([expect.objectContaining({ from: 10, to: 10.9 })]);
    expect(beats).toEqual([]); // 10.9 is still beyond the lookahead: the grid is where it was
    scheduler.stop();
  });

  it('click times are the same with and without a hum', () => {
    const run = (hum) => {
      const { ac, beats, scheduler } = rig(audioCtx(10), { scheduleHum: hum });
      scheduler.start(120);
      for (let i = 0; i < 20; i += 1) { ac.currentTime += 0.1; vi.advanceTimersByTime(100); }
      scheduler.stop();
      return beats;
    };
    const withHum = run(scheduleHumAt);
    expect(withHum).toEqual(run(() => null));
    expect(withHum.slice(0, 3)).toEqual([10.08, 10.58, 11.08]);
  });

  it('stop() cancels the hum', () => {
    const { hums, scheduler } = rig();
    scheduler.start(60, { anchorEpochMs: EPOCH + 1500 });
    scheduler.stop();
    expect(hums[0].cancel).toHaveBeenCalledTimes(1);
  });

  it('a restart right after a click does not hum', () => {
    const ac = audioCtx(10);
    scheduleBlipAt(ac, 9.8);
    const { hums, scheduler } = rig(ac);
    scheduler.start(60, { anchorEpochMs: EPOCH + 500 });
    expect(hums).toEqual([]);
    scheduler.stop();
  });
});
