import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveStreamKeeper } from './liveStreamKeeper.js';

const notAllowed = () => Object.assign(new Error('play() failed because the user did not interact'), { name: 'NotAllowedError' });

function fakeEl() {
  const el = new EventTarget();
  el.paused = true;
  el.isConnected = true;
  el.play = vi.fn(() => { el.paused = false; return Promise.resolve(); });
  el.load = vi.fn();
  el.firePause = () => { el.paused = true; el.dispatchEvent(new Event('pause')); };
  el.firePlaying = () => { el.paused = false; el.dispatchEvent(new Event('playing')); };
  return el;
}
function fakeDoc() {
  const doc = new EventTarget();
  doc.hidden = false;
  doc.setHidden = (value) => { doc.hidden = value; doc.dispatchEvent(new Event('visibilitychange')); };
  return doc;
}
const flush = () => vi.advanceTimersByTimeAsync(0);

let log;
beforeEach(() => {
  vi.useFakeTimers();
  log = { warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
});
afterEach(() => { vi.useRealTimers(); });

const events = (level, name) => log[level].mock.calls.filter(([e]) => e === name);

describe('createLiveStreamKeeper: autoplay refused', () => {
  it('retries on a timer (2 s doubling) and logs the first refusal at warn', async () => {
    const el = fakeEl();
    const doc = fakeDoc();
    el.play.mockRejectedValueOnce(notAllowed()).mockRejectedValueOnce(notAllowed());
    createLiveStreamKeeper({ el, doc, log });
    await flush();
    expect(el.play).toHaveBeenCalledTimes(1);
    expect(events('warn', 'remote-stream.play-refused')).toHaveLength(1);
    expect(events('warn', 'remote-stream.play-refused')[0][1]).toMatchObject({ name: 'NotAllowedError' });
    await vi.advanceTimersByTimeAsync(1999);
    expect(el.play).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(el.play).toHaveBeenCalledTimes(2);
    expect(events('warn', 'remote-stream.play-refused')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3999);
    expect(el.play).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(el.play).toHaveBeenCalledTimes(3);
    expect(el.paused).toBe(false);
  });

  it('tries once on the next pointerdown or keydown, then drops the listener', async () => {
    const el = fakeEl();
    const doc = fakeDoc();
    el.play.mockRejectedValueOnce(notAllowed());
    createLiveStreamKeeper({ el, doc, log });
    await flush();
    doc.dispatchEvent(new Event('pointerdown'));
    await flush();
    expect(el.play).toHaveBeenCalledTimes(2);
    el.firePlaying();
    el.paused = true; // a later keydown must not play again through a stale listener
    doc.dispatchEvent(new Event('keydown'));
    expect(el.play).toHaveBeenCalledTimes(2);
  });

  it('tries again when the page becomes visible', async () => {
    const el = fakeEl();
    const doc = fakeDoc();
    el.play.mockRejectedValueOnce(notAllowed());
    createLiveStreamKeeper({ el, doc, log });
    await flush();
    doc.setHidden(true);
    doc.setHidden(false);
    await flush();
    expect(el.play).toHaveBeenCalledTimes(2);
  });
});

describe('createLiveStreamKeeper: pause fight', () => {
  it('replays a stray pause, never while hidden', async () => {
    const el = fakeEl();
    const doc = fakeDoc();
    createLiveStreamKeeper({ el, doc, log });
    await flush();
    el.firePause();
    await flush();
    expect(el.play).toHaveBeenCalledTimes(2);
    doc.hidden = true;
    el.firePause();
    await flush();
    expect(el.play).toHaveBeenCalledTimes(2);
  });

  it('stands down after 3 replays in 10 s, until playing, a command, or visibility', async () => {
    const el = fakeEl();
    const doc = fakeDoc();
    const keeper = createLiveStreamKeeper({ el, doc, log });
    await flush();
    for (let i = 0; i < 4; i += 1) { el.firePause(); await flush(); }
    expect(el.play).toHaveBeenCalledTimes(4); // mount + 3 replays
    expect(events('warn', 'remote-stream.pause-fight')).toHaveLength(1);
    el.firePause();
    await flush();
    expect(el.play).toHaveBeenCalledTimes(4);

    keeper.resume('command-play');
    await flush();
    expect(el.play).toHaveBeenCalledTimes(5);

    for (let i = 0; i < 4; i += 1) { el.firePause(); await flush(); }
    expect(el.play).toHaveBeenCalledTimes(8);
    doc.setHidden(true);
    doc.setHidden(false);
    await flush();
    expect(el.play).toHaveBeenCalledTimes(9);
  });

  it('allows fresh replays once the window has passed', async () => {
    const el = fakeEl();
    const doc = fakeDoc();
    createLiveStreamKeeper({ el, doc, log });
    await flush();
    for (let i = 0; i < 3; i += 1) { el.firePause(); await flush(); }
    await vi.advanceTimersByTimeAsync(10000);
    el.firePause();
    await flush();
    expect(el.play).toHaveBeenCalledTimes(5);
    expect(events('warn', 'remote-stream.pause-fight')).toHaveLength(0);
  });
});

describe('createLiveStreamKeeper: stream drops and unmount', () => {
  it('reloads with backoff after error or ended', async () => {
    const el = fakeEl();
    createLiveStreamKeeper({ el, doc: fakeDoc(), log });
    await flush();
    el.dispatchEvent(new Event('ended'));
    await vi.advanceTimersByTimeAsync(999);
    expect(el.load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(el.load).toHaveBeenCalledTimes(1);
    el.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(1999);
    expect(el.load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(el.load).toHaveBeenCalledTimes(2);
  });

  it('never replays a detached or disposed element', async () => {
    const el = fakeEl();
    const doc = fakeDoc();
    const keeper = createLiveStreamKeeper({ el, doc, log });
    await flush();
    el.isConnected = false;
    el.firePause();
    keeper.dispose();
    el.isConnected = true;
    el.firePause();
    doc.dispatchEvent(new Event('pointerdown'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(el.play).toHaveBeenCalledTimes(1);
  });
});
