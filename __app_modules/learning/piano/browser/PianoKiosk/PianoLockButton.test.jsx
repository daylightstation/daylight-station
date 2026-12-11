import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import PianoUserContext from './PianoUserContext.jsx';
import PianoLockButton from './PianoLockButton.jsx';

vi.mock('../../../../../frontend/src/lib/api.mjs', () => ({ DaylightAPI: vi.fn() }));

const withUser = (value, node) => render(<PianoUserContext.Provider value={value}>{node}</PianoUserContext.Provider>);

describe('PianoLockButton', () => {
  it('shows a labelled Lock while a parent profile is open, and one tap locks', () => {
    const lockParent = vi.fn(() => true);
    withUser({ parentUnlocked: true, lockParent }, <PianoLockButton source="header" />);
    const button = screen.getByRole('button', { name: /lock/i });
    expect(button.textContent).toMatch(/Lock/);
    fireEvent.click(button);
    expect(lockParent).toHaveBeenCalledWith('header');
  });

  it('is absent on a child profile and outside the piano kiosk', () => {
    withUser({ parentUnlocked: false, lockParent: vi.fn() }, <PianoLockButton />);
    expect(screen.queryByRole('button', { name: /lock/i })).toBeNull();
    render(<PianoLockButton />);
    expect(screen.queryByRole('button', { name: /lock/i })).toBeNull();
  });
});
