// @vitest-environment daylight-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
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
    expect(container.querySelectorAll('.piano-2048__cell .piano-2048__value')).toHaveLength(0);
    expect(container.querySelectorAll('.piano-2048__tile .piano-2048__value').length).toBeGreaterThanOrEqual(2);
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

describe('the board in motion', () => {
  const row = (...values) => [...values, ...Array(16 - values.length).fill(0)];
  const BASE = {
    runId: 'run-a', phase: 'PLAYING', score: 0, bestTile: 2, prompts: null, matched: null, level: null,
    moves: [], blocked: { direction: null, count: 0 }, startGame: () => {},
  };
  let view;
  const show = (game) => {
    run.game = { ...BASE, bestTile: Math.max(...game.board), ...game };
    if (view) view.rerender(<Piano2048 activeNotes={NO_NOTES} />);
    else view = render(<Piano2048 activeNotes={NO_NOTES} />);
    return view.container;
  };
  const tiles = (container) => [...container.querySelectorAll('.piano-2048__tile')];
  const live = (container) => tiles(container).filter((el) => !el.classList.contains('piano-2048__tile--absorbed'));

  beforeEach(() => { vi.useFakeTimers(); view = null; });
  afterEach(() => { view?.unmount(); run.game = null; vi.useRealTimers(); });

  it('draws 16 empty cells and one element per tile, each placed on its cell', () => {
    const container = show({ board: row(2, 0, 0, 0, 0, 4) });
    expect(container.querySelectorAll('.piano-2048__cell')).toHaveLength(16);
    expect(tiles(container)).toHaveLength(2);
    expect(tiles(container).map((el) => [el.style.getPropertyValue('--col'), el.style.getPropertyValue('--row'), el.textContent]))
      .toEqual([['0', '0', '2'], ['1', '1', '4']]);
  });

  it('a slide keeps the tile element and moves it; a merge pops a new tile over its two sources', () => {
    let container = show({ board: row(2, 2, 0, 4) });
    const [first] = tiles(container);
    container = show({ board: row(4, 4, 0, 0), moves: ['left'], score: 4 });
    expect(tiles(container)[0]).toBe(first);
    expect(first.style.getPropertyValue('--col')).toBe('0');
    expect(container.querySelectorAll('.piano-2048__tile--absorbed')).toHaveLength(2);
    expect(container.querySelectorAll('.piano-2048__tile--merged')).toHaveLength(1);
    expect(live(container).map((el) => el.textContent)).toEqual(['4', '4']);
  });

  it('a gain rises off the score, and is gone after it has risen', () => {
    show({ board: row(2, 2) });
    const container = show({ board: row(4), moves: ['left'], score: 4 });
    expect(container.querySelector('.piano-2048__gain').textContent).toBe('+4');
    act(() => { vi.advanceTimersByTime(2000); });
    expect(container.querySelector('.piano-2048__gain')).toBeNull();
  });

  it('a merge under 128 throws no sparks; 128 and up shakes the board and bursts, and the burst is cleared', () => {
    show({ board: row(32, 32) });
    let container = show({ board: row(64), moves: ['left'], score: 64 });
    expect(container.querySelectorAll('.piano-2048__spark')).toHaveLength(0);
    container = show({ board: row(64, 64), moves: ['left', 'left'], score: 64 });
    container = show({ board: row(128), moves: ['left', 'left', 'left'], score: 192 });
    expect(container.querySelectorAll('.piano-2048__spark').length).toBeGreaterThan(0);
    expect(container.querySelector('.piano-2048__board').dataset.jolt).toBe('shake');
    act(() => { vi.advanceTimersByTime(2000); });
    expect(container.querySelectorAll('.piano-2048__spark')).toHaveLength(0);
    expect(container.querySelector('.piano-2048__board').dataset.jolt).toBeUndefined();
  });

  it('flashes 128 the first time a run makes it, and only the first', () => {
    show({ board: row(64, 64, 64, 64) });
    let container = show({ board: row(128, 128), moves: ['left'], score: 256 });
    expect([...container.querySelectorAll('.piano-2048__milestone')].map((el) => el.textContent)).toEqual(['128']);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(container.querySelector('.piano-2048__milestone')).toBeNull();
    container = show({ board: row(64, 64, 128, 128), moves: ['left', 'up'], score: 256 });
    container = show({ board: row(128, 256), moves: ['left', 'up', 'left'], score: 640 });
    expect([...container.querySelectorAll('.piano-2048__milestone')].map((el) => el.textContent)).toEqual(['256']);
  });

  it('a blocked try nudges the board toward it, and moves no tile', () => {
    let container = show({ board: row(2, 4) });
    const before = tiles(container);
    container = show({ board: row(2, 4), blocked: { direction: 'left', count: 1 } });
    expect(container.querySelector('.piano-2048__board').dataset.jolt).toBe('nudge-left');
    expect(tiles(container)).toEqual(before);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(container.querySelector('.piano-2048__board').dataset.jolt).toBeUndefined();
  });

  it('a rematch clears every effect and every tile of the old run', () => {
    show({ board: row(64, 64) });
    let container = show({ board: row(128), moves: ['left'], score: 128 });
    expect(container.querySelectorAll('.piano-2048__spark').length).toBeGreaterThan(0);
    container = show({ runId: 'run-b', board: row(0, 0, 2, 0, 2), moves: [], score: 0 });
    expect(container.querySelectorAll('.piano-2048__spark, .piano-2048__milestone, .piano-2048__gain, .piano-2048__ring')).toHaveLength(0);
    expect(container.querySelector('.piano-2048__board').dataset.jolt).toBeUndefined();
    expect(tiles(container).map((el) => el.textContent)).toEqual(['2', '2']);
    expect(container.querySelectorAll('.piano-2048__tile--absorbed, .piano-2048__tile--merged')).toHaveLength(0);
  });

  it('a win bursts behind the result card', () => {
    show({ board: row(1024, 1024) });
    const container = show({ phase: 'COMPLETE', board: row(2048, 0, 2), moves: ['left'], score: 2048 });
    expect(container.querySelectorAll('.piano-2048__spark--win').length).toBeGreaterThan(0);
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
