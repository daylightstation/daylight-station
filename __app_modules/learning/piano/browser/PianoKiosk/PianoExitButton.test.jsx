import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../ui/icons/Icon.jsx', () => ({ default: ({ name }) => <span data-icon={name} /> }));

import PianoExitButton, { exitTargetFor } from './PianoExitButton.jsx';
import { PianoFullscreenProvider } from './PianoFullscreenContext.jsx';
import ActivePianoContext from './PianoConfig.jsx';

const store = () => ({ getItem: () => null, setItem() {}, removeItem() {} });

function Where() { return <output data-testid="where">{useLocation().pathname}</output>; }

const renderAt = (path, { kiosk = true } = {}) => {
  const button = <><PianoExitButton /><Where /></>;
  const ui = kiosk ? (
    <ActivePianoContext.Provider value={{ config: {}, pianoId: 'p', basePath: '/piano' }}>
      <PianoFullscreenProvider storage={store()}>{button}</PianoFullscreenProvider>
    </ActivePianoContext.Provider>
  ) : button;
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={ui} /></Routes></MemoryRouter>);
};

describe('exitTargetFor', () => {
  it('leaves a game for the games list, a mode index for home, and has nowhere to go from home', () => {
    expect(exitTargetFor('/piano/games/connect-four', '/piano')).toEqual({ to: '/piano/games', label: 'Games' });
    expect(exitTargetFor('/piano/games/chess/review', '/piano')).toEqual({ to: '/piano/games', label: 'Games' });
    expect(exitTargetFor('/piano/singalong/song/9', '/piano')).toEqual({ to: '/piano/singalong', label: 'Karaoke' });
    expect(exitTargetFor('/piano/games', '/piano')).toEqual({ to: '/piano', label: 'Home' });
    expect(exitTargetFor('/piano/placement/x', '/piano/')).toEqual({ to: '/piano/placement', label: 'Back' });
    expect(exitTargetFor('/piano', '/piano')).toBeNull();
    expect(exitTargetFor('/elsewhere', '/piano')).toBeNull();
  });
});

describe('PianoExitButton', () => {
  it('is one labelled tap from a game back to the games list', () => {
    renderAt('/piano/games/connect-four');
    const exit = screen.getByRole('button', { name: 'Back to Games' });
    expect(exit.textContent).toContain('Games');
    fireEvent.click(exit);
    expect(screen.getByTestId('where').textContent).toBe('/piano/games');
  });

  it('draws nothing on the home screen', () => {
    renderAt('/piano');
    expect(screen.queryByRole('button', { name: /Back to/ })).toBeNull();
  });

  it('draws nothing outside the kiosk (the keyboard-only office screen)', () => {
    renderAt('/piano/games/connect-four', { kiosk: false });
    expect(screen.queryByRole('button', { name: /Back to/ })).toBeNull();
  });
});
