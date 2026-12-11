// 2048 rules on a flat, row-major 4x4 board; 0 is an empty cell. Pure: every
// function leaves its input alone. `rng` returns [0, 1).

const SIZE = 4;
const LINES = [0, 1, 2, 3];

// Each line's cell indexes, listed from the edge the tiles slide toward.
export const LANES = Object.freeze({
  left: LINES.map((r) => LINES.map((c) => r * SIZE + c)),
  right: LINES.map((r) => LINES.map((c) => r * SIZE + (SIZE - 1 - c))),
  up: LINES.map((c) => LINES.map((r) => r * SIZE + c)),
  down: LINES.map((c) => LINES.map((r) => (SIZE - 1 - r) * SIZE + c)),
});

export function slide(board, direction) {
  const next = [...board];
  let gained = 0;
  for (const lane of LANES[direction]) {
    const tiles = lane.map((i) => board[i]).filter(Boolean);
    const merged = [];
    for (let i = 0; i < tiles.length; i += 1) {
      if (tiles[i] === tiles[i + 1]) {
        merged.push(tiles[i] * 2);
        gained += tiles[i] * 2;
        i += 1; // a merged tile does not merge again in the same move
      } else {
        merged.push(tiles[i]);
      }
    }
    lane.forEach((cell, i) => { next[cell] = merged[i] ?? 0; });
  }
  return { board: next, gained, moved: next.some((value, i) => value !== board[i]) };
}

export function spawn(board, rng) {
  const empty = board.flatMap((value, i) => (value ? [] : [i]));
  if (!empty.length) return [...board];
  const next = [...board];
  const cell = empty[Math.floor(rng() * empty.length)];
  next[cell] = rng() < 0.9 ? 2 : 4;
  return next;
}

export function createBoard(rng) {
  return spawn(spawn(Array(SIZE * SIZE).fill(0), rng), rng);
}

export function canMove(board) {
  return Object.keys(LANES).some((direction) => slide(board, direction).moved);
}
