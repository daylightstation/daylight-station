import { describe, it, expect } from 'vitest';
import { leavesOf, validateModel } from './editModel.mjs';

const seg = (id, start, end, extra = {}) => ({
  type: 'segment', id, origin: null, name: id, kind: 'song', song: null,
  start, end, confidence: null, handSet: false, confidenceSet: false, ...extra,
});
const flat = (...root) => ({ shape: 'flat', listKey: 'segments', readOnly: null, root });
const kinds = ['song'];

describe('leavesOf', () => {
  it('lists a group\'s own segments first, then its child groups', () => {
    const model = { shape: 'groups', listKey: 'groups', readOnly: null, root: [
      { type: 'group', id: 'g0', title: 'A', kind: 'section', children: [
        { type: 'group', id: 'g0.0', title: 'A1', kind: 'scene', children: [seg('c')] },
        seg('a'), seg('b'),
      ] },
      { type: 'group', id: 'g1', title: 'B', kind: 'section', children: [seg('d')] },
    ] };
    expect(leavesOf(model.root).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('reads the root in document order: segments between root groups play where they stand', () => {
    const root = [
      { type: 'group', id: 'g0', title: 'A', kind: 'section', children: [seg('a')] },
      seg('b'), seg('c'),
      { type: 'group', id: 'g2', title: 'C', kind: 'section', children: [seg('d')] },
      seg('e'),
    ];
    expect(leavesOf(root).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('validateModel', () => {
  const codes = (m, o = { kinds }) => validateModel(m, o).errors.map((e) => `${e.id}:${e.code}`);
  it('passes a clean model', () => {
    expect(validateModel(flat(seg('a', 0, 5), seg('b', 6, 9)), { kinds })).toEqual({ ok: true, errors: [] });
  });
  it('span-order for [5,5]', () => expect(codes(flat(seg('a', 5, 5)))).toEqual(['a:span-order']));
  it('span-range below zero and beyond duration', () => {
    expect(codes(flat(seg('a', -1, 3)))).toEqual(['a:span-range']);
    expect(codes(flat(seg('a', 1, 11)), { duration: 10, kinds })).toEqual(['a:span-range']);
    expect(codes(flat(seg('a', 1, 11)))).toEqual([]);
  });
  it('overlap with the previous timed leaf', () => {
    expect(codes(flat(seg('a', 0, 10), seg('b', 12, 20), seg('c', 15, 30)))).toEqual(['c:overlap']);
  });
  it('out-of-order when starting before the previous start', () => {
    expect(codes(flat(seg('a', 10, 20), seg('b', 5, 8)))).toEqual(['b:out-of-order']);
  });
  it('null spans raise no order or overlap error and are skipped for neighbours', () => {
    expect(codes(flat(seg('a', 0, 10), seg('b', null, null), seg('c', 11, 20)))).toEqual([]);
  });
  it('name-empty, kind-unknown', () => {
    expect(codes(flat(seg('a', 0, 1, { name: '  ' })))).toEqual(['a:name-empty']);
    expect(codes(flat(seg('a', 0, 1, { kind: 'zzz' })))).toEqual(['a:kind-unknown']);
  });
  it('group-empty', () => {
    const m = { shape: 'groups', listKey: 'groups', readOnly: null,
      root: [{ type: 'group', id: 'g0', title: 'x', kind: 'section', children: [] }] };
    expect(codes(m)).toEqual(['g0:group-empty']);
  });
  it('group-order: a segment after a child group', () => {
    const m = { shape: 'groups', listKey: 'groups', readOnly: null, root: [
      { type: 'group', id: 'g0', title: 'x', kind: 'section', children: [
        { type: 'group', id: 'g0.0', title: 'y', kind: 'scene', children: [seg('a', 2, 3)] },
        seg('b', 0, 1),
      ] },
    ] };
    expect(codes(m)).toEqual(['b:group-order']);
  });
  it('group-order: root level is exempt (writer wraps loose root segments)', () => {
    const g = (id, a) => ({ type: 'group', id, title: 'x', kind: 'section', children: [seg(`${id}s`, a, a + 1)] });
    const m = { shape: 'groups', listKey: 'groups', readOnly: null, root: [g('g0', 0), seg('b', 2, 3), g('g1', 4)] };
    expect(codes(m)).toEqual([]);
  });
  it('read-only models are not ok', () => {
    const m = { ...flat(seg('a', 0, 1)), readOnly: 'times stored as starts' };
    const r = validateModel(m, { kinds });
    expect(r.ok).toBe(false);
    expect(r.errors[0].code).toBe('read-only');
  });
});
