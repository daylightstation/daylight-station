import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PlayerOverlayPaused } from './PlayerOverlayPaused.jsx';

afterEach(() => cleanup());

const paused = { shouldRender: true, isVisible: true, pauseOverlayActive: true, seconds: 30 };

describe('PlayerOverlayPaused: a paused episode names its show and season', () => {
  it('shows Up for the show and Down for the season', () => {
    render(<PlayerOverlayPaused {...paused} episodePlace={{ show: { id: 'plex:59493', title: 'Bluey (2018)' }, season: { id: 'plex:59494', title: 'Season 1' } }} />);
    expect(screen.getByTestId('paused-episode-place').textContent).toBe('▲ Bluey (2018)▼ Season 1');
  });
  it('nothing without an episode place', () => {
    render(<PlayerOverlayPaused {...paused} />);
    expect(screen.queryByTestId('paused-episode-place')).toBeNull();
  });
});
