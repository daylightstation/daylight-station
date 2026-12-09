import { describe, it, expect, vi, beforeEach } from 'vitest';
import { speak, clipUrl, stopSpeaking } from './speak.js';

class FakeAudio {
  static made = [];
  constructor(src) { this.src = src; this.listeners = {}; this.paused = false; FakeAudio.made.push(this); }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  emit(type) { (this.listeners[type] ?? []).forEach((fn) => fn()); }
  play() { return FakeAudio.refuse ? Promise.reject(new Error('NotAllowed')) : Promise.resolve(); }
  pause() { this.paused = true; }
}

beforeEach(() => { FakeAudio.made = []; FakeAudio.refuse = false; stopSpeaking(); });

describe('speak', () => {
  it('plays the server clip for the line', async () => {
    const done = speak('Next: Story time', { AudioCtor: FakeAudio, synth: null });
    expect(FakeAudio.made[0].src).toBe('/api/v1/speech/clip?text=Next%3A%20Story%20time');
    FakeAudio.made[0].emit('ended');
    expect(await done).toBe('played');
    expect(clipUrl('a b')).toBe('/api/v1/speech/clip?text=a%20b');
  });

  it('a newer line stops the older one', async () => {
    const first = speak('One', { AudioCtor: FakeAudio, synth: null });
    speak('Two', { AudioCtor: FakeAudio, synth: null });
    expect(await first).toBe('stopped');
    expect(FakeAudio.made[0].paused).toBe(true);
  });

  it('falls back to the device voice when the clip fails, and is silent without one', async () => {
    globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    const synth = { cancel: vi.fn(), speak: vi.fn() };
    const viaDevice = speak('Hello', { AudioCtor: FakeAudio, synth });
    FakeAudio.made[0].emit('error');
    expect(await viaDevice).toBe('device');
    expect(synth.speak.mock.calls[0][0].text).toBe('Hello');
    FakeAudio.refuse = true;
    expect(await speak('Hello', { AudioCtor: FakeAudio, synth: null })).toBe('silent');
    delete globalThis.SpeechSynthesisUtterance;
  });

  it('ignores empty lines and lets a caller bind the element', async () => {
    expect(await speak('   ')).toBe('silent');
    const unbind = vi.fn();
    const bind = vi.fn(() => unbind);
    const done = speak('Hi', { AudioCtor: FakeAudio, synth: null, bindElement: bind });
    expect(bind).toHaveBeenCalledWith(FakeAudio.made[0]);
    FakeAudio.made[0].emit('ended');
    await done;
    expect(unbind).toHaveBeenCalled();
  });
});
