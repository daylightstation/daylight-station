// Where each tile went. The engine moves numbers; the view needs to know that
// the 8 now in cell 3 is the 8 that was in cell 1, so it can slide it there.
// Pure apart from the id counter.
//
// Tile = { id, value, cell, fresh?, mergedInto?, merged? }
//   fresh       spawned by this move
//   merged      the result of a merge made by this move
//   mergedInto  absorbed by this move: kept one step at its destination (so
//               the view can slide it into the merge), dropped on the next

import { LANES } from './engine2048.js';

let nextId = 0;
const newId = () => { nextId += 1; return `t${nextId}`; };

const tile = (value, cell, extra = {}) => ({ id: newId(), value, cell, ...extra });

/** One plain tile per filled cell. */
export function startTiles(board) {
  return board.flatMap((value, cell) => (value ? [tile(value, cell)] : []));
}

const drawn = (tiles) => {
  const board = Array(16).fill(0);
  for (const t of tiles) if (!t.mergedInto) board[t.cell] = t.value;
  return board;
};

/**
 * Follow the tiles through a slide toward `direction` that produced
 * `nextBoard` (the slid board plus any spawned tile). Should the tiles not
 * reach `nextBoard` (a board the view did not see arrive), start over from it.
 *
 * @returns {{ tiles: object[], merges: { cell: number, value: number }[] }}
 */
export function advanceTiles(tiles, direction, nextBoard) {
  const live = tiles
    .filter((t) => !t.mergedInto)
    .map(({ id, value, cell }) => ({ id, value, cell }));
  const at = new Map(live.map((t) => [t.cell, t]));
  const out = [];
  const merges = [];

  for (const lane of LANES[direction]) {
    const inLane = lane.map((cell) => at.get(cell)).filter(Boolean);
    let slot = 0;
    for (let i = 0; i < inLane.length; i += 1) {
      const cell = lane[slot];
      const a = inLane[i];
      const b = inLane[i + 1];
      if (b && a.value === b.value) {
        const result = tile(a.value * 2, cell, { merged: true });
        out.push({ ...a, cell, mergedInto: result.id }, { ...b, cell, mergedInto: result.id }, result);
        merges.push({ cell, value: result.value });
        i += 1; // a merged tile does not merge again in the same move
      } else {
        out.push({ ...a, cell });
      }
      slot += 1;
    }
  }

  const slid = drawn(out);
  for (let cell = 0; cell < 16; cell += 1) {
    if (nextBoard[cell] && !slid[cell]) {
      out.push(tile(nextBoard[cell], cell, { fresh: true }));
      slid[cell] = nextBoard[cell];
    }
  }

  if (slid.some((value, cell) => value !== nextBoard[cell])) {
    return { tiles: startTiles(nextBoard), merges: [] };
  }
  return { tiles: out, merges };
}
