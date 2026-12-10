// @vitest-environment daylight-dom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { addressingPolicyFor } from '../game-platform/addressing/addressingPolicy.js';
import Icon from '../ui/icons/Icon.jsx';

vi.mock('../../../../../frontend/src/lib/logging/singleton.js', () => {
  const stub = { debug() {}, info() {}, warn() {}, error() {}, sampled() {}, log() {}, child: () => stub };
  return { getChildLogger: () => stub, getDaylightLogger: () => stub, default: () => stub };
});
vi.mock('../game-platform/api/createPianoGameClient.js', () => ({
  createPianoGameClient: () => ({ saveGame: vi.fn(async () => null) }),
}));

// The real hook, unless a test supplies the run it wants on screen.
const { run } = vi.hoisted(() => ({ run: { game: null } }));
vi.mock('./use2048Game.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, use2048Game: (args) => { const real = actual.use2048Game(args); return run.game ?? real; } };
});

const { Piano2048, keyboardSpan } = await import('./Piano2048.jsx');

const NO_NOTES = new Map();

describe('Piano2048', () => {
  it('puts left and down beside the board on the left, up and right on the right, with score and best tile above', () => {
    const { container } = render(
      <Piano2048 activeNotes={NO_NOTES} addressingPolicy={addressingPolicyFor({ learnerId: 'learner_1' })} />,
    );
    const names = (side) => [...container.querySelectorAll(`.piano-2048__tiles--${side} .action-staff__icon`)]
      .map((icon) => icon.getAttribute('aria-label'));
    expect(names('left')).toEqual(['Slide left', 'Slide down']);
    expect(names('right')).toEqual(['Slide up', 'Slide right']);
    expect(container.querySelectorAll('.piano-2048__cell')).toHaveLength(16);
    expect(container.querySelectorAll('.piano-2048__cell .piano-2048__value').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('.piano-2048__stats').textContent).toMatch(/Score.*Best tile/);
    expect(container.querySelector('.piano-2048__stats').compareDocumentPosition(
      container.querySelector('.piano-2048__play-area'),
    ) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lights no target keys on the keyboard', () => {
    const { container } = render(<Piano2048 activeNotes={NO_NOTES} addressingPolicy={null} />);
    expect(container.querySelector('.piano-2048__keyboard')).not.toBeNull();
    expect(container.querySelectorAll('.piano-2048__keyboard [class*="target"]')).toHaveLength(0);
  });
});

describe('the result card', () => {
  it('holds for 1.8 s before a key can start the rematch', () => {
    let now = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const startGame = vi.fn();
    run.game = {
      phase: 'GAME_OVER', board: Array(16).fill(2), score: 0, bestTile: 2,
      prompts: null, matched: null, level: null, moves: [], startGame,
    };
    const view = render(<Piano2048 activeNotes={NO_NOTES} />);
    const keys = (notes) => view.rerender(<Piano2048 activeNotes={new Map(notes.map((n) => [n, { velocity: 80 }]))} />);
    const press = () => { keys([]); keys([60]); };

    now += 1799;
    press();
    expect(startGame).not.toHaveBeenCalled();

    now += 1;
    press();
    expect(startGame).toHaveBeenCalledTimes(1);

    view.unmount();
    run.game = null;
    clock.mockRestore();
  });
});

describe('keyboardSpan', () => {
  it('is C3 to C5 for chords', () => {
    expect(keyboardSpan({ vocabulary: 'chords', tier: 0, texture: 'triad', clefs: 'grand' }))
      .toEqual({ startNote: 48, endNote: 72 });
  });

  it('covers every note the level can deal, in the clefs it uses', () => {
    const grand = keyboardSpan({ vocabulary: 'staff', tier: 0, texture: 'single', clefs: 'grand' });
    expect(grand.startNote).toBeLessThanOrEqual(53);
    expect(grand.endNote).toBeGreaterThanOrEqual(67);
    const treble = keyboardSpan({ vocabulary: 'staff', tier: 0, texture: 'triad', clefs: 'treble-only' });
    expect(treble.startNote).toBeLessThanOrEqual(60);
    expect(treble.endNote).toBeGreaterThanOrEqual(71); // G4's triad reaches up to the octave above
  });
});

describe('the 2048 icon', () => {
  it('renders as an inline SVG in currentColor at 1em', () => {
    const { container } = render(<Icon name="game-2048" />);
    const svg = container.querySelector('.piano-icon svg');
    expect(svg).not.toBeNull();
    expect(svg.getAttribute('width')).toBe('1em');
    expect(container.innerHTML).toMatch(/currentColor/);
  });
});
