import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSoloKeyTap } from './useSoloKeyTap.js';

const held = (...notes) => new Map(notes.map((n) => [n, { velocity: 80 }]));

function setup(note = 21) {
  const onTap = vi.fn();
  const view = renderHook(({ notes, enabled }) => useSoloKeyTap(notes, note, onTap, enabled), {
    initialProps: { notes: held(), enabled: true },
  });
  const press = (...notes) => view.rerender({ notes: held(...notes), enabled: true });
  return { onTap, press, view };
}

describe('useSoloKeyTap: one key, pressed and let go with nothing else down', () => {
  it('a tap alone fires on release', () => {
    const t = setup();
    t.press(21);
    expect(t.onTap).not.toHaveBeenCalled();
    t.press();
    expect(t.onTap).toHaveBeenCalledTimes(1);
  });

  it('the launcher combo (lowest with highest, either order) never fires it', () => {
    const t = setup();
    t.press(21); t.press(21, 108); t.press(108); t.press();
    t.press(108); t.press(21, 108); t.press(21); t.press();
    t.press(21, 108); t.press();
    expect(t.onTap).not.toHaveBeenCalled();
  });

  it('nor a press made while another key is down, or with keys still down at release', () => {
    const t = setup();
    t.press(60); t.press(60, 21); t.press(60); t.press();
    t.press(21); t.press(21, 64); t.press(64); t.press();
    expect(t.onTap).not.toHaveBeenCalled();
  });

  it('does nothing while disabled', () => {
    const t = setup();
    t.view.rerender({ notes: held(21), enabled: false });
    t.view.rerender({ notes: held(), enabled: false });
    expect(t.onTap).not.toHaveBeenCalled();
  });

  it('switched off mid-press it never fires, and switched back on a key still down needs a fresh press', () => {
    const t = setup();
    t.press(21);
    t.view.rerender({ notes: held(), enabled: false }); // e.g. the launcher opened over the game
    t.view.rerender({ notes: held(21), enabled: false });
    t.view.rerender({ notes: held(21), enabled: true });
    t.press();
    expect(t.onTap).not.toHaveBeenCalled();
    t.press(21); t.press();
    expect(t.onTap).toHaveBeenCalledTimes(1);
  });
});
