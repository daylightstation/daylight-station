import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { useSegmentKeys } from './useSegmentKeys.js';
import { SEEK_SEC, SEEK_BIG_SEC } from '../ContentFilter/useReviewKeys.js';

const handlers = () => ({ togglePlay: vi.fn(), playCut: vi.fn(), markIn: vi.fn(), markOut: vi.fn(), commit: vi.fn(), seekBy: vi.fn(),
  snapChapter: vi.fn(), toPlayhead: vi.fn(), remove: vi.fn(), nextCut: vi.fn(), prevCut: vi.fn(), escape: vi.fn(() => true) });
function Host({ h, enabled = true }) {
  useSegmentKeys(h, { enabled });
  return (<div><input data-testid="text" /><button type="button" data-testid="btn">b</button><span role="slider" tabIndex={0} data-testid="handle" /></div>);
}
const press = (key, init = {}, target = document.body) => fireEvent.keyDown(target, { key, ...init });
afterEach(() => { document.body.innerHTML = ''; });

describe('useSegmentKeys', () => {
  it('maps Space, P, I, O, Enter, Delete and Esc', () => {
    const h = handlers(); render(<Host h={h} />);
    press(' '); expect(h.togglePlay).toHaveBeenCalledTimes(1);
    press('p'); expect(h.playCut).toHaveBeenCalledTimes(1);
    press('i'); expect(h.markIn).toHaveBeenCalledTimes(1);
    press('o'); expect(h.markOut).toHaveBeenCalledTimes(1);
    press('Enter'); expect(h.commit).toHaveBeenCalledTimes(1);
    press('Delete'); expect(h.remove).toHaveBeenCalledTimes(1);
    press('Escape'); expect(h.escape).toHaveBeenCalledTimes(1);
  });
  it('← → seek by the review constants, Shift for the big step', () => {
    const h = handlers(); render(<Host h={h} />);
    press('ArrowRight'); expect(h.seekBy).toHaveBeenLastCalledWith(SEEK_SEC);
    press('ArrowLeft', { shiftKey: true }); expect(h.seekBy).toHaveBeenLastCalledWith(-SEEK_BIG_SEC);
  });
  it('Shift+Home/End snap to a chapter mark, even from a focused handle; plain Home/End on a handle stay the handle\'s', () => {
    const h = handlers(); render(<Host h={h} />);
    const handle = screen.getByTestId('handle');
    handle.focus();
    press('End', { shiftKey: true }, handle); expect(h.snapChapter).toHaveBeenCalledTimes(1);
    press('Home', {}, handle); expect(h.toPlayhead).not.toHaveBeenCalled();
    handle.blur();
    press('Home'); expect(h.toPlayhead).toHaveBeenCalledTimes(1);
  });
  it('leaves typing alone and stands down when disabled', () => {
    const h = handlers(); const { unmount } = render(<Host h={h} />);
    const text = screen.getByTestId('text');
    text.focus();
    press('o', {}, text); press(' ', {}, text);
    expect(h.markOut).not.toHaveBeenCalled(); expect(h.togglePlay).not.toHaveBeenCalled();
    unmount();
    const h2 = handlers(); render(<Host h={h2} enabled={false} />);
    press('o'); expect(h2.markOut).not.toHaveBeenCalled();
  });
  it('Esc in a text field leaves the field and drops nothing', () => {
    const h = handlers(); render(<Host h={h} />);
    const text = screen.getByTestId('text');
    text.focus();
    press('Escape', {}, text);
    expect(document.activeElement).not.toBe(text);
    expect(h.escape).not.toHaveBeenCalled();
  });
  it('a focused button keeps Enter, but Space still plays', () => {
    const h = handlers(); render(<Host h={h} />);
    const btn = screen.getByTestId('btn');
    btn.focus();
    press('Enter', {}, btn); expect(h.commit).not.toHaveBeenCalled();
    press(' ', {}, btn); expect(h.togglePlay).toHaveBeenCalledTimes(1);
  });
  it('Tab / Shift+Tab and Page Down / Page Up step through the cuts, even from a focused button; a text field keeps Tab', () => {
    const h = handlers(); render(<Host h={h} />);
    press('Tab'); expect(h.nextCut).toHaveBeenCalledTimes(1);
    press('Tab', { shiftKey: true }); expect(h.prevCut).toHaveBeenCalledTimes(1);
    press('PageDown'); expect(h.nextCut).toHaveBeenCalledTimes(2);
    press('PageUp'); expect(h.prevCut).toHaveBeenCalledTimes(2);
    const btn = screen.getByTestId('btn'); btn.focus();
    press('Tab', {}, btn); expect(h.nextCut).toHaveBeenCalledTimes(3);
    const text = screen.getByTestId('text'); text.focus();
    press('Tab', {}, text); expect(h.nextCut).toHaveBeenCalledTimes(3);
  });
});
