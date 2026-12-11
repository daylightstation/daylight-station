import { describe, expect, it } from 'vitest';
import { canMove, createBoard, slide, spawn } from './engine2048.js';
import { advanceTiles, startTiles } from './tileTracks.js';

const DIRECTIONS = ['left', 'right', 'up', 'down'];

/** The board the live tiles draw: what the player should see once motion settles. */
function boardOf(tiles) {
  const board = Array(16).fill(0);
  for (const tile of tiles) {
    if (tile.mergedInto) continue;
    expect(board[tile.cell]).toBe(0); // two live tiles never share a cell
    board[tile.cell] = tile.value;
  }
  return board;
}

// A small seeded rng, so a failure can be replayed.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const row = (...values) => [...values, ...Array(12).fill(0)];

describe('startTiles', () => {
  it('gives each filled cell one tile with its own id', () => {
    const tiles = startTiles(row(2, 0, 4, 0));
    expect(tiles.map(({ cell, value }) => [cell, value])).toEqual([[0, 2], [2, 4]]);
    expect(new Set(tiles.map((t) => t.id)).size).toBe(2);
  });
});

describe('advanceTiles', () => {
  it('slides a tile and keeps its id', () => {
    const before = startTiles(row(0, 0, 0, 2));
    const { tiles, merges } = advanceTiles(before, 'left', row(2, 0, 0, 0));
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ id: before[0].id, cell: 0, value: 2 });
    expect(tiles[0].fresh).toBeFalsy();
    expect(merges).toEqual([]);
  });

  it('marks the spawned tile fresh', () => {
    const before = startTiles(row(0, 0, 0, 2));
    const next = row(2, 0, 0, 0);
    next[15] = 4;
    const { tiles } = advanceTiles(before, 'left', next);
    const fresh = tiles.filter((t) => t.fresh);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ cell: 15, value: 4 });
  });

  it('merges 2 2 2 2 into two 4s, keeping both pairs at their destinations for one step', () => {
    const before = startTiles(row(2, 2, 2, 2));
    const { tiles, merges } = advanceTiles(before, 'left', row(4, 4, 0, 0));
    expect(merges).toEqual([{ cell: 0, value: 4 }, { cell: 1, value: 4 }]);
    const absorbed = tiles.filter((t) => t.mergedInto);
    expect(absorbed.map((t) => [t.id, t.cell])).toEqual([
      [before[0].id, 0], [before[1].id, 0], [before[2].id, 1], [before[3].id, 1],
    ]);
    const results = tiles.filter((t) => t.merged);
    expect(results.map((t) => [t.cell, t.value])).toEqual([[0, 4], [1, 4]]);
    expect(absorbed.map((t) => t.mergedInto)).toEqual([results[0].id, results[0].id, results[1].id, results[1].id]);
    expect(before.map((t) => t.id)).not.toContain(results[0].id);
  });

  it('merges 4 4 8 once: the new 8 does not take the old 8', () => {
    const before = startTiles(row(4, 4, 8, 0));
    const { tiles, merges } = advanceTiles(before, 'left', row(8, 8, 0, 0));
    expect(merges).toEqual([{ cell: 0, value: 8 }]);
    const eight = tiles.find((t) => t.id === before[2].id);
    expect(eight).toMatchObject({ cell: 1, value: 8 });
    expect(eight.mergedInto).toBeFalsy();
  });

  it('drops absorbed tiles on the next step, and clears fresh and merged', () => {
    const first = advanceTiles(startTiles(row(2, 2, 0, 0)), 'left', row(4, 0, 0, 0)).tiles;
    const { tiles } = advanceTiles(first, 'right', row(0, 0, 0, 4));
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ id: first.find((t) => t.merged).id, cell: 3, value: 4 });
    expect(tiles[0].merged).toBeFalsy();
    expect(tiles[0].fresh).toBeFalsy();
  });

  it('a slide that changes nothing keeps every tile as it was', () => {
    const before = startTiles(row(2, 4, 0, 0));
    const { tiles, merges } = advanceTiles(before, 'left', row(2, 4, 0, 0));
    expect(tiles.map(({ id, cell, value }) => ({ id, cell, value })))
      .toEqual(before.map(({ id, cell, value }) => ({ id, cell, value })));
    expect(merges).toEqual([]);
  });

  it('starts over from the board when the tiles cannot reach it', () => {
    const before = startTiles(row(2, 0, 0, 0));
    const { tiles, merges } = advanceTiles(before, 'left', row(8, 16, 0, 0));
    expect(boardOf(tiles)).toEqual(row(8, 16, 0, 0));
    expect(tiles.some((t) => t.fresh || t.merged)).toBe(false);
    expect(merges).toEqual([]);
  });

  it('tracks 500 random moves: the tiles always draw the board, ids unique and kept across slides', () => {
    for (const seed of [1, 7, 42]) {
      const rng = seeded(seed);
      let board = createBoard(rng);
      let tiles = startTiles(board);
      for (let move = 0; move < 500; move += 1) {
        if (!canMove(board)) { board = createBoard(rng); tiles = startTiles(board); continue; }
        const direction = DIRECTIONS[Math.floor(rng() * 4)];
        const slid = slide(board, direction);
        const next = slid.moved ? spawn(slid.board, rng) : board;
        const result = advanceTiles(tiles, direction, next);
        expect(boardOf(result.tiles)).toEqual(next);
        const ids = result.tiles.map((t) => t.id);
        expect(new Set(ids).size).toBe(ids.length);
        // Every tile that was live and not merged away is still here, same id, same value.
        const kept = new Map(result.tiles.map((t) => [t.id, t]));
        for (const old of tiles) {
          if (old.mergedInto) { expect(kept.has(old.id)).toBe(false); continue; }
          const now = kept.get(old.id);
          expect(now).toBeDefined();
          expect(now.value).toBe(old.value);
        }
        expect(result.merges.reduce((sum, m) => sum + m.value, 0)).toBe(slid.moved ? slid.gained : 0);
        tiles = result.tiles;
        board = next;
      }
    }
  });
});
