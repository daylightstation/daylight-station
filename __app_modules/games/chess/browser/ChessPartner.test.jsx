import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ChessPartner from "./ChessPartner.jsx";

function memory() {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), kept };
}

const square = (name) => document.querySelector(`[data-square="${name}"]`);

describe('chess against the device, by touch', () => {
  it('plays a tapped move, answers it, and keeps the game for the player', async () => {
    vi.useFakeTimers();
    const storage = memory();
    render(<ChessPartner userId="kid-a" storage={storage} replyDelayMs={10} />);
    fireEvent.click(square('e2'));
    fireEvent.click(square('e4'));
    expect(screen.getByRole('status').textContent).toBe('Thinking...');
    await act(async () => { vi.advanceTimersByTime(20); });
    expect(screen.getByRole('status').textContent).toBe('Your move');
    const saved = JSON.parse(storage.kept.get('chess-partner:kid-a'));
    expect(saved.moves).toHaveLength(2);
    vi.useRealTimers();
  });

  it('starts over at the chosen level', () => {
    render(<ChessPartner userId="kid-a" storage={memory()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Steady' }));
    fireEvent.click(screen.getByRole('button', { name: 'New game' }));
    expect(document.querySelector('.chess-partner__level').textContent).toBe('Steady');
  });
});
