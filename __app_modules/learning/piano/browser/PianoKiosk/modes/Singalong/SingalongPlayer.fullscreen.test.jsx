// SingalongPlayer.fullscreen.test.jsx — browser full screen takes only the video
// box, so the transport chrome (and its full-screen button) is left outside it.
// The way back out must therefore be drawn INSIDE the full-screen box, labelled,
// and must not be eaten by the surface's tap-to-pause.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SingalongPlayer from './SingalongPlayer.jsx';

vi.mock('../../usePianoPlayback.js', () => ({
  usePianoPlayback: () => ({ setPlaying: vi.fn(), setVideoActive: vi.fn(), playing: false, videoActive: false }),
}));
vi.mock('../../usePianoMix.js', () => ({ usePianoMix: () => ({ mediaLevel: 1, setMediaLevel: vi.fn() }) }));
vi.mock('../../PianoBreadcrumbContext.jsx', () => ({ usePianoBreadcrumb: () => {} }));
vi.mock('../../PianoUserContext.jsx', () => ({ usePianoUser: () => ({ currentUser: 'user_1' }) }));
vi.mock('./useKeyShift.js', () => ({ default: vi.fn() }));
const toggle = vi.hoisted(() => vi.fn());
vi.mock('../../../../../../../__capabilities/playback/browser/player/Player.jsx', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return {
    default: forwardRef((props, ref) => {
      useImperativeHandle(ref, () => ({
        getMediaElement: () => null, getCurrentTime: () => 0, getDuration: () => 0,
        play: vi.fn(), pause: vi.fn(), toggle, seek: vi.fn(),
      }), []);
      return <div data-testid="player-stub" />;
    }),
  };
});

afterEach(() => {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
});

describe('SingalongPlayer — full screen', () => {
  it('draws a labelled way out inside the full-screen box, and one tap leaves', async () => {
    const exitFullscreen = vi.fn();
    document.exitFullscreen = exitFullscreen;
    render(<SingalongPlayer lecture={{ plex: '1', label: 'Song' }} onBack={vi.fn()} />);
    const stub = await screen.findByTestId('player-stub');
    expect(screen.queryByRole('button', { name: 'Exit full screen' })).toBeNull();

    const box = stub.closest('.piano-singalong-player__video');
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: box });
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });

    const exit = screen.getByRole('button', { name: 'Exit full screen' });
    expect(box.contains(exit)).toBe(true);
    toggle.mockClear();
    fireEvent.click(exit);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(toggle).not.toHaveBeenCalled(); // not a pause tap
  });
});
