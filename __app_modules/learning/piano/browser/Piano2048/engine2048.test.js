import { describe, it, expect } from 'vitest';
import { createBoard, slide, spawn, canMove } from './engine2048.js';

// Lay `row` along every line of the board so that sliding toward `direction`
// reads it the way a left slide reads `row`.
function indexOf(direction, line, step) {
  if (direction === 'left') return line * 4 + step;
  if (direction === 'right') return line * 4 + 3 - step;
  if (direction === 'up') return step * 4 + line;
  return (3 - step) * 4 + line;
}
function boardWith(direction, row, line = 0) {
  const board = Array(16).fill(0);
  row.forEach((value, step) => { board[indexOf(direction, line, step)] = value; });
  return board;
}
const rowOf = (board, direction, line = 0) => [0, 1, 2, 3].map((step) => board[indexOf(direction, line, step)]);
const sequence = (...values) => { let i = 0; return () => values[i++]; };

describe.each(['left', 'right', 'up', 'down'])('slide %s', (direction) => {
  it.each([
    [[2, 2, 2, 2], [4, 4, 0, 0], 8],
    [[4, 4, 8, 0], [8, 8, 0, 0], 8],
    [[2, 2, 2, 0], [4, 2, 0, 0], 4],
    [[0, 2, 0, 4], [2, 4, 0, 0], 0],
  ])('%j becomes %j', (row, expected, gained) => {
    const board = boardWith(direction, row);
    const result = slide(board, direction);
    expect(rowOf(result.board, direction)).toEqual(expected);
    expect(result.gained).toBe(gained);
    expect(result.moved).toBe(true);
    expect(board).toEqual(boardWith(direction, row));
  });

  it('reports no move when nothing shifts', () => {
    const result = slide(boardWith(direction, [2, 0, 0, 0]), direction);
    expect(result).toEqual({ board: boardWith(direction, [2, 0, 0, 0]), gained: 0, moved: false });
  });

  it('slides every line and sums what was gained', () => {
    const board = boardWith(direction, [2, 2, 0, 0], 0).map((v, i) => v || boardWith(direction, [4, 4, 0, 0], 3)[i]);
    const result = slide(board, direction);
    expect(rowOf(result.board, direction, 0)).toEqual([4, 0, 0, 0]);
    expect(rowOf(result.board, direction, 3)).toEqual([8, 0, 0, 0]);
    expect(result.gained).toBe(12);
  });
});

describe('spawn', () => {
  it('places a 2 when the value roll is under 0.9, else a 4', () => {
    expect(spawn(Array(16).fill(0), sequence(0, 0.89))[0]).toBe(2);
    expect(spawn(Array(16).fill(0), sequence(0, 0.9))[0]).toBe(4);
  });

  it('only fills an empty cell and leaves the input alone', () => {
    const board = Array(16).fill(8);
    board[9] = 0;
    const next = spawn(board, sequence(0.99, 0));
    expect(next[9]).toBe(2);
    expect(board[9]).toBe(0);
  });

  it('returns a full board unchanged', () => {
    const board = Array(16).fill(8);
    expect(spawn(board, () => 0)).toEqual(board);
  });
});

describe('createBoard', () => {
  it('is 16 cells with two tiles', () => {
    const board = createBoard(() => 0);
    expect(board).toHaveLength(16);
    expect(board.filter(Boolean)).toEqual([2, 2]);
  });
});

describe('canMove', () => {
  const stuck = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2];

  it('is false on a full board with no equal neighbours', () => {
    expect(canMove(stuck)).toBe(false);
  });

  it('is true with an empty cell, an equal pair across, or an equal pair down', () => {
    expect(canMove(stuck.map((v, i) => (i === 15 ? 0 : v)))).toBe(true);
    expect(canMove(stuck.map((v, i) => (i === 1 ? 2 : v)))).toBe(true);
    expect(canMove(stuck.map((v, i) => (i === 4 ? 2 : v)))).toBe(true);
  });
});
