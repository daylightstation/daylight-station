import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { matchPrompt } from './promptMatcher.js';
import { STAFF_SETTLE_MS, usePromptBindings } from './usePromptBindings.js';

const C = [0, 4, 7];
const chord = (symbol, pitchClasses, bass = null) => ({
  kind: 'chord', root: 'C', quality: 'major', symbol, pitchClasses, bass,
});
const staff = (...pitches) => ({ kind: 'staff', pitches, clef: 'treble' });
const STAFF = { up: staff(60), down: staff(67) };
const CHORDS = { up: chord('C', C), down: chord('C7', [0, 4, 7, 10]) };
const notes = (...midi) => new Map(midi.map((note) => [note, { velocity: 80 }]));

function setup(prompts) {
  const onFire = vi.fn();
  let props = { held: [], prompts, enabled: true };
  const view = renderHook(
    (p) => usePromptBindings(notes(...p.held), p.prompts, onFire, p.enabled),
    { initialProps: props },
  );
  const update = (next) => { props = { ...props, ...next }; view.rerender(props); };
  return {
    unmount: view.unmount,
    onFire,
    update,
    hold: (...held) => update({ held }),
    wait: (ms) => act(() => { vi.advanceTimersByTime(ms); }),
    matched: () => view.result.current.matched,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('matchPrompt', () => {
  it('wants a staff prompt exactly', () => {
    expect(matchPrompt([60], STAFF)).toBe('up');
    expect(matchPrompt([60, 62], STAFF)).toBeNull();
    expect(matchPrompt([72], STAFF)).toBeNull();
    expect(matchPrompt([], STAFF)).toBeNull();
    expect(matchPrompt([64, 60], { up: staff(60, 64) })).toBe('up');
  });

  it('matches a chord by pitch class in any octave', () => {
    expect(matchPrompt([48, 64, 67, 72], CHORDS)).toBe('up');
    expect(matchPrompt([60, 64, 67, 70], CHORDS)).toBe('down');
    expect(matchPrompt([60, 64], CHORDS)).toBeNull();
  });

  it('holds a slash chord to its bass, including a bass of C', () => {
    const slash = { up: chord('C/E', C, 4) };
    expect(matchPrompt([64, 67, 72], slash)).toBe('up');
    expect(matchPrompt([60, 64, 67], slash)).toBeNull();
    expect(matchPrompt([64, 67, 72], { up: chord('C', C, 0) })).toBeNull();
  });
});

describe('usePromptBindings', () => {
  it('fires a held staff prompt once, after 40 ms, however long it is held', () => {
    expect(STAFF_SETTLE_MS).toBe(40);
    const t = setup(STAFF);
    t.hold(60);
    t.wait(39);
    expect(t.onFire).not.toHaveBeenCalled();
    t.wait(1);
    expect(t.onFire.mock.calls).toEqual([['up']]);
    expect(t.matched()).toBe('up');
    t.wait(2000);
    t.hold(60);
    expect(t.onFire).toHaveBeenCalledTimes(1);
    t.hold();
    expect(t.matched()).toBeNull();
    t.hold(60);
    t.wait(40);
    expect(t.onFire).toHaveBeenCalledTimes(2);
  });

  it('moves nothing for a forearm that lands on a prompted note first', () => {
    const t = setup(STAFF);
    t.hold(60);
    t.wait(5);
    t.hold(60, 61);
    t.wait(5);
    t.hold(60, 61, 62);
    t.wait(500);
    t.hold(61, 62);
    t.hold(62);
    t.wait(500);
    t.hold();
    t.wait(500);
    expect(t.onFire).not.toHaveBeenCalled();
  });

  it('fires a 10 ms tap once, on release', () => {
    const t = setup(STAFF);
    t.hold(60);
    t.wait(10);
    t.hold();
    t.wait(500);
    expect(t.onFire.mock.calls).toEqual([['up']]);
  });

  it('fires a quick two-note tap once when the fingers lift one at a time', () => {
    const t = setup({ up: staff(60, 64) });
    t.hold(60, 64);
    t.wait(10);
    t.hold(60);
    t.wait(500);
    expect(t.onFire).not.toHaveBeenCalled();
    t.hold();
    expect(t.onFire.mock.calls).toEqual([['up']]);
  });

  it('drops a pending staff fire on new prompts, disable and unmount', () => {
    const redealt = setup(STAFF);
    redealt.hold(60);
    redealt.wait(10);
    redealt.update({ prompts: { up: staff(60), down: staff(69) } });
    redealt.wait(500);
    redealt.hold();
    expect(redealt.onFire).not.toHaveBeenCalled();

    const disabled = setup(STAFF);
    disabled.hold(60);
    disabled.wait(10);
    disabled.update({ enabled: false });
    disabled.wait(500);
    expect(disabled.onFire).not.toHaveBeenCalled();

    const gone = setup(STAFF);
    gone.hold(60);
    gone.wait(10);
    gone.unmount();
    gone.wait(500);
    expect(gone.onFire).not.toHaveBeenCalled();
  });

  it('never fires on a wrong staff shape, nor on what is left as it lifts', () => {
    const t = setup(STAFF);
    t.hold(60, 62);
    t.wait(500);
    t.hold(60);
    t.wait(500);
    t.hold();
    expect(t.onFire).not.toHaveBeenCalled();
  });

  it('does not fire again until every key is up', () => {
    const t = setup(STAFF);
    t.hold(60);
    t.wait(40);
    t.hold(60, 67);
    t.hold(67);
    t.wait(500);
    expect(t.onFire).toHaveBeenCalledTimes(1);
  });

  it('ignores keys held when new prompts arrive until they are pressed again', () => {
    const t = setup(STAFF);
    t.hold(62);
    t.update({ prompts: { up: staff(62) } });
    t.wait(500);
    expect(t.onFire).not.toHaveBeenCalled();
    t.hold();
    t.hold(62);
    t.wait(40);
    expect(t.onFire.mock.calls).toEqual([['up']]);
  });

  it('keeps its arming when the same prompts come back as a new object', () => {
    const t = setup(CHORDS);
    t.hold(60, 64);
    t.update({ prompts: { ...CHORDS } });
    t.hold(60, 64, 67);
    t.hold();
    expect(t.onFire.mock.calls).toEqual([['up']]);
  });

  it('is silent while disabled or without prompts, and arms on enable only with keys up', () => {
    const t = setup(STAFF);
    t.update({ enabled: false });
    t.hold(60);
    t.update({ enabled: true });
    expect(t.onFire).not.toHaveBeenCalled();
    t.update({ held: [], prompts: null });
    t.hold(60);
    t.hold();
    expect(t.onFire).not.toHaveBeenCalled();
    t.update({ prompts: STAFF });
    t.hold(60);
    t.wait(40);
    expect(t.onFire).toHaveBeenCalledTimes(1);
  });

  it('fires only the seventh when a triad grows into it', () => {
    const t = setup(CHORDS);
    t.hold(60, 64, 67);
    t.wait(500);
    expect(t.matched()).toBe('up');
    t.hold(60, 64, 67, 70);
    expect(t.matched()).toBeNull();
    t.wait(500);
    expect(t.matched()).toBe('down');
    expect(t.onFire).not.toHaveBeenCalled();
    t.hold();
    expect(t.onFire.mock.calls).toEqual([['down']]);
  });

  it('previews a chord only after it has been still for 140 ms', () => {
    const t = setup(CHORDS);
    t.hold(60, 64, 67);
    t.wait(139);
    expect(t.matched()).toBeNull();
    t.wait(1);
    expect(t.matched()).toBe('up');
  });

  it('fires a triad once when released one finger at a time', () => {
    const t = setup(CHORDS);
    t.hold(60);
    t.hold(60, 64);
    t.hold(60, 64, 67);
    t.hold(60, 64);
    t.wait(500);
    t.hold(60);
    t.wait(500);
    t.hold();
    expect(t.onFire.mock.calls).toEqual([['up']]);
  });

  it('does not preview the smaller chord left behind by a release', () => {
    const t = setup(CHORDS);
    t.hold(60, 64, 67, 70);
    t.hold(60, 64, 67);
    t.wait(500);
    expect(t.matched()).toBeNull();
    t.hold();
    expect(t.onFire.mock.calls).toEqual([['down']]);
  });

  it('takes a corrected note as the new shape', () => {
    const t = setup(CHORDS);
    t.hold(60, 63, 67);
    t.hold(60, 67);
    t.hold(60, 64, 67);
    t.hold();
    expect(t.onFire.mock.calls).toEqual([['up']]);
  });

  it('plays a slash chord only over its bass', () => {
    const t = setup({ up: chord('C/E', C, 4) });
    t.hold(60, 64, 67);
    t.hold();
    expect(t.onFire).not.toHaveBeenCalled();
    t.hold(64, 67, 72);
    t.hold(67, 72);
    t.hold();
    expect(t.onFire.mock.calls).toEqual([['up']]);
  });
});
