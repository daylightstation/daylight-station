import { describe, it, expect } from 'vitest';
import model from '../../../../../shared/contracts/content-segments/__fixtures__/1995.model.json';
import { validateModel } from '../../../../../shared/contracts/content-segments/editModel.mjs';
import {
  setSpan, setFields, addSegment, deleteSegment, groupSegments, ungroup,
  renameGroup, leavesOf, neighboursOf, isDirty,
} from './segmentTree.js';

const root = model.root;
const find = (nodes, id) => {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) { const f = find(n.children, id); if (f) return f; }
  }
  return null;
};
const ids = (nodes) => nodes.map((n) => n.id);

describe('segmentTree', () => {
  it('leavesOf is re-exported', () => {
    expect(leavesOf(root).map((l) => l.id)).toEqual(['s0','s1','s2','s3','s4','s5','s6','s7','s8','s9','s10']);
  });

  it('setSpan sets times, handSet, and does not mutate', () => {
    const before = JSON.stringify(root);
    const next = setSpan(root, 's1', [170, 400]);
    const s1 = find(next, 's1');
    expect([s1.start, s1.end, s1.handSet]).toEqual([170, 400, true]);
    expect(JSON.stringify(root)).toBe(before);
  });

  it('setFields applies only given fields; confidence also sets confidenceSet', () => {
    const a = find(setFields(root, 's0', { name: 'X', kind: 'talk', song: null }), 's0');
    expect([a.name, a.kind, a.song, a.confidenceSet]).toEqual(['X', 'talk', null, false]);
    const b = find(setFields(root, 's0', { confidence: 'verified' }), 's0');
    expect([b.confidence, b.confidenceSet, b.name]).toEqual(['verified', true, 'O Come, All Ye Faithful']);
  });

  it('addSegment lands between s0 and s1 in g0', () => {
    const { root: next, id } = addSegment(root, [165, 167]);
    expect(id).toBe('n1');
    expect(ids(find(next, 'g0').children)).toEqual(['s0', 'n1', 's1', 's2']);
    expect(find(next, 'n1')).toMatchObject({
      type: 'segment', kind: 'song', name: '', confidence: 'verified', handSet: true, start: 165, end: 167,
    });
    expect(addSegment(next, [168, 168.5]).id).toBe('n2');
  });

  it('addSegment before everything goes into the first leaf group; after goes to the last', () => {
    const first = addSegment(setSpan(root, 's0', [10, 20]), [1, 2]).root;
    expect(ids(find(first, 'g0').children)[0]).toBe('n1');
    const last = addSegment(root, [2300, 2310]).root;
    expect(ids(find(last, 'g4').children)).toEqual(['s9', 's10', 'n1']);
  });

  it('addSegment into an empty tree appends to root', () => {
    expect(ids(addSegment([], [1, 2]).root)).toEqual(['n1']);
  });

  it('addSegment anchored on a timed leaf lands right after it, before an untimed leaf that follows', () => {
    const untimed = setSpan(root, 's1', [null, null]);
    const { root: next } = addSegment(untimed, [170, 175]);
    expect(ids(find(next, 'g0').children)).toEqual(['s0', 'n1', 's1', 's2']);
    expect(validateModel({ ...model, root: next }, { kinds: ['song', 'introduction', 'speech'] }).errors.filter((e) => e.code !== 'name-empty')).toEqual([]);
  });

  it('addSegment into a tree with no timed leaf goes to the end of the root, and plays last', () => {
    const blank = leavesOf(root).reduce((r, l) => setSpan(r, l.id, [null, null]), root);
    const { root: next } = addSegment(blank, [5, 9]);
    expect(next.at(-1).id).toBe('n1');
    expect(leavesOf(next).at(-1).id).toBe('n1');
  });

  it('deleting the only segment of the only root group leaves an empty root', () => {
    const one = [{ type: 'group', id: 'g0', title: 'Only', kind: 'section', children: [find(root, 's0')] }];
    expect(deleteSegment(one, 's0')).toEqual([]);
  });

  it('ungrouping a middle root group keeps play order (the root reads in place)', () => {
    const next = ungroup(root, 'g1');
    expect(ids(next)).toEqual(['g0', 's3', 's4', 's5', 'g2', 'g3', 'g4']);
    expect(leavesOf(next).map((l) => l.id)).toEqual(['s0','s1','s2','s3','s4','s5','s6','s7','s8','s9','s10']);
    expect(validateModel({ ...model, root: next }).ok).toBe(true);
  });

  it('grouping a middle run of a flat root keeps play order', () => {
    const flat = leavesOf(root);
    const next = groupSegments(flat, ['s3', 's4'], 'Mid');
    expect(next.map((n) => n.id)).toEqual(['s0', 's1', 's2', 'n1', 's5', 's6', 's7', 's8', 's9', 's10']);
    expect(leavesOf(next).map((l) => l.id)).toEqual(['s0','s1','s2','s3','s4','s5','s6','s7','s8','s9','s10']);
  });

  it('deleteSegment removes the leaf and prunes groups left empty', () => {
    expect(ids(find(deleteSegment(root, 's1'), 'g0').children)).toEqual(['s0', 's2']);
    expect(find(deleteSegment(root, 's8'), 'g3')).toBeNull();
  });

  it('groupSegments wraps contiguous siblings', () => {
    const next = groupSegments(root, ['s4', 's5'], 'Pair');
    const g = find(next, 'n1');
    expect(g).toMatchObject({ type: 'group', title: 'Pair' });
    expect(ids(g.children)).toEqual(['s4', 's5']);
    expect(ids(find(next, 'g1').children)).toEqual(['s3', 'n1']);
  });

  it('groupSegments leaves root unchanged for non-contiguous, cross-parent, or empty input', () => {
    expect(groupSegments(root, ['s3', 's5'], 'X')).toBe(root);
    expect(groupSegments(root, ['s2', 's3'], 'X')).toBe(root);
    expect(groupSegments(root, [], 'X')).toBe(root);
    expect(groupSegments(root, ['nope'], 'X')).toBe(root);
  });

  it('ungroup puts the leaves into the root at the group place', () => {
    const next = ungroup(root, 'g1');
    expect(ids(next)).toEqual(['g0', 's3', 's4', 's5', 'g2', 'g3', 'g4']);
    expect(ungroup(root, 'zzz')).toBe(root);
  });

  it('ungroup of g1 leaves no group-order error', () => {
    const r = validateModel({ ...model, root: ungroup(root, 'g1') });
    expect(r.errors.filter((e) => e.code === 'group-order')).toEqual([]);
  });

  it('ungroup/groupSegments refuse to put a segment after a child group in a non-root parent', () => {
    const seg = (id, a) => ({ type: 'segment', id, name: id, kind: 'song', start: a, end: a + 1 });
    const inner = { type: 'group', id: 'gi', title: 'i', kind: 'scene', children: [seg('x', 5), seg('y', 6)] };
    const other = { type: 'group', id: 'go', title: 'o', kind: 'scene', children: [seg('z', 9)] };
    const tree = [{ type: 'group', id: 'p', title: 'p', kind: 'section', children: [seg('a', 0), inner] }];
    expect(ungroup(tree, 'gi')).not.toBe(tree);
    const t1 = [{ type: 'group', id: 'p', title: 'p', kind: 'section', children: [inner, other] }];
    expect(ungroup(t1, 'go')).toBe(t1);
    expect(ungroup(t1, 'gi')).not.toBe(t1);
    const t2 = [{ type: 'group', id: 'p', title: 'p', kind: 'section', children: [other, inner] }];
    expect(ungroup(t2, 'gi')).toBe(t2);
    const t3 = [{ type: 'group', id: 'p', title: 'p', kind: 'section', children: [seg('a', 0), seg('b', 1), seg('c', 2), inner] }];
    expect(groupSegments(t3, ['b', 'c'], 'G')).not.toBe(t3);
    expect(groupSegments(t3, ['a', 'b'], 'G')).toBe(t3);
  });

  it('renameGroup', () => {
    expect(find(renameGroup(root, 'g2', 'Lands'), 'g2').title).toBe('Lands');
  });

  it('neighboursOf returns adjacent timed leaves', () => {
    expect(neighboursOf(root, 's3')).toEqual({ prev: root[0].children[2], next: find(root, 's4') });
    expect(neighboursOf(root, 's0').prev).toBeNull();
    expect(neighboursOf(root, 's10').next).toBeNull();
  });

  it('isDirty compares structurally', () => {
    expect(isDirty(root, JSON.parse(JSON.stringify(root)))).toBe(false);
    expect(isDirty(root, setSpan(root, 's0', [1, 2]))).toBe(true);
  });
});

describe('splitSegment and gapsOf', () => {
  it('splits a segment at a time inside it; the new half follows it in its group', async () => {
    const { splitSegment, leavesOf } = await import('./segmentTree.js');
    const { root, id } = splitSegment(model.root, 's1', 300);
    const ls = leavesOf(root);
    const i = ls.findIndex((l) => l.id === 's1');
    expect(ls[i]).toMatchObject({ start: 168.6, end: 300, handSet: true });
    expect(ls[i + 1]).toMatchObject({ id, start: 300, end: 398.6, name: '', kind: 'song', confidence: 'verified' });
    expect(root[0].children.map((n) => n.id)).toEqual(['s0', 's1', id, 's2']);
  });
  it('refuses a split at the edge or outside', async () => {
    const { splitSegment } = await import('./segmentTree.js');
    expect(splitSegment(model.root, 's1', 168.6).root).toBe(model.root);
    expect(splitSegment(model.root, 's1', 500).root).toBe(model.root);
  });
  it('finds the uncovered stretches of at least `min` seconds', async () => {
    const { gapsOf, setSpan } = await import('./segmentTree.js');
    expect(gapsOf(model.root, { min: 5 })).toEqual([]);
    const shrunk = setSpan(model.root, 's1', [168.6, 250]);
    const gaps = gapsOf(shrunk, { min: 5, duration: 2353.5 });
    expect(gaps[0]).toMatchObject({ start: 250, end: 401.1 });
    expect(gaps[0].before.id).toBe('s1');
    expect(gaps[0].after.id).toBe('s2');
    expect(gaps.at(-1)).toMatchObject({ start: 2282.1, end: 2353.5, after: null });
  });
});

describe('start-timed recordings: joined boundaries', () => {
  // Three pieces end to end: [0, 47], [47, 183], [183, 246].
  const startsRoot = [
    { type: 'segment', id: 's0', origin: 0, name: 'A', start: 0, end: 47, handSet: false },
    { type: 'segment', id: 's1', origin: 1, name: 'B', start: 47, end: 183, handSet: false },
    { type: 'segment', id: 's2', origin: 2, name: 'C', start: 183, end: 246, handSet: false },
  ];
  it('moving an in point moves the previous piece\'s end; only the moved piece is hand-set', async () => {
    const { setSpanJoined } = await import('./segmentTree.js');
    const r = setSpanJoined(startsRoot, 's1', [50, 183]);
    expect(r[0]).toMatchObject({ end: 50, handSet: false });
    expect(r[1]).toMatchObject({ start: 50, end: 183, handSet: true });
  });
  it('moving an out point moves the next piece\'s start, which becomes hand-set', async () => {
    const { setSpanJoined } = await import('./segmentTree.js');
    const r = setSpanJoined(startsRoot, 's1', [47, 180]);
    expect(r[1]).toMatchObject({ end: 180, handSet: false });
    expect(r[2]).toMatchObject({ start: 180, handSet: true });
  });
  it('the last piece\'s end is its own (the end of music)', async () => {
    const { setSpanJoined } = await import('./segmentTree.js');
    expect(setSpanJoined(startsRoot, 's2', [183, 250])[2]).toMatchObject({ end: 250, handSet: true });
  });
  it('joinStarts re-derives ends after a delete', async () => {
    const { joinStarts, deleteSegment } = await import('./segmentTree.js');
    const r = joinStarts(deleteSegment(startsRoot, 's1'));
    expect(r.map((l) => [l.start, l.end])).toEqual([[0, 183], [183, 246]]);
  });
});
