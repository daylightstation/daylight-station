import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import {
  parseCst, stringifyAll, pairIndex, seqUnits, unitText, setSeq, reindent, seqPairText,
  replacePair, insertPairAfter, removePair, formatScalar, setScalar, commentsIn,
} from './yamlCstEdit.mjs';

const FIX = path.resolve(__dirname, '../../../../../shared/contracts/content-segments/__fixtures__');
const SIDECAR = fs.readFileSync(path.join(FIX, '1995.sidecar.yml'), 'utf8');
const WORK = fs.readFileSync(path.join(FIX, '1995.work.yml'), 'utf8');

describe('yamlCstEdit', () => {
  it('round-trips the fixtures byte for byte', () => {
    for (const text of [SIDECAR, WORK]) expect(stringifyAll(parseCst(text).tokens)).toBe(text);
  });

  it('refuses multi-document and malformed text', () => {
    expect(() => parseCst('a: 1\n---\nb: 2\n')).toThrow(/single/);
    expect(() => parseCst('a: [1\n')).toThrow();
    expect(() => parseCst('- 1\n')).toThrow(/block map/);
  });

  it('sets a scalar in place and keeps its trailing comment', () => {
    const { tokens, map } = parseCst('a: x  # note\nb: 1\n');
    expect(setScalar(map.items[0].value, 'x')).toBe(false);
    expect(setScalar(map.items[0].value, 'Joy: to the World')).toBe(true);
    expect(setScalar(map.items[1].value, 2)).toBe(true);
    expect(stringifyAll(tokens)).toBe('a: "Joy: to the World"  # note\nb: 2\n');
  });

  it('keeps single quotes and quotes strings that would read as another type', () => {
    const { tokens, map } = parseCst("a: 'q: r'\nb: x\n");
    setScalar(map.items[0].value, "it's: here");
    setScalar(map.items[1].value, '1995');
    expect(stringifyAll(tokens)).toBe("a: 'it''s: here'\nb: \"1995\"\n");
    expect(YAML.parse(stringifyAll(tokens))).toEqual({ a: "it's: here", b: '1995' });
  });

  it('formats scalars plain only when they read back unchanged', () => {
    expect(formatScalar('Silent Night')).toBe('Silent Night');
    expect(formatScalar('true')).toBe('"true"');
    expect(formatScalar('- dash')).toBe('"- dash"');
    expect(formatScalar('a, b', { inFlow: true })).toBe('"a, b"');
    expect(formatScalar(null)).toBe('null');
    expect(formatScalar(397.25)).toBe('397.25');
  });

  it('reorders sequence items with their own comment lines', () => {
    const text = 'k:\n  - a  # one\n  # about b\n  - b\n  # tail\nz: 1\n';
    const { tokens, map } = parseCst(text);
    const pair = map.items[pairIndex(map, 'k')];
    const { indent, units, tail } = seqUnits(pair);
    expect(units).toHaveLength(2);
    setSeq(pair, [units[1], units[0]].map((u) => unitText(u, indent)), tail, indent);
    expect(stringifyAll(tokens)).toBe('k:\n  # about b\n  - b\n  - a  # one\n  # tail\nz: 1\n');
  });

  it('rebuilds an unchanged sequence byte for byte', () => {
    const { tokens, map } = parseCst(WORK);
    const pair = map.items[pairIndex(map, 'groups')];
    const { indent, units, tail } = seqUnits(pair);
    setSeq(pair, units.map((u) => unitText(u, indent)), tail, indent);
    expect(stringifyAll(tokens)).toBe(WORK);
  });

  it('re-indents items moved to a deeper list', () => {
    expect(reindent('- n: 1\n  name: X\n\n  # c\n', 2)).toBe('  - n: 1\n    name: X\n\n    # c\n');
    expect(reindent('    - a\n  b\n', -4)).toBe('- a\nb\n');
  });

  it('replaces, inserts and removes pairs', () => {
    const { tokens, map } = parseCst('# head\nsegments:\n- a\nb: 1\n');
    replacePair(map, pairIndex(map, 'segments'), seqPairText('groups', 0, ['- x\n']), 0);
    insertPairAfter(map, -1, 'c: 2\n');
    removePair(map, 0);
    expect(stringifyAll(tokens)).toBe('# head\nb: 1\nc: 2\n');
    const nested = parseCst('l:\n  - n: 1\n    name: X\n');
    const m = nested.map.items[0].value.items[0].value;
    removePair(m, 0);
    expect(stringifyAll(nested.tokens)).toBe('l:\n  - name: X\n');
  });

  it('collects comments', () => {
    expect(commentsIn('a: 1  # one\n# two\nb: |\n  # not a comment\n')).toEqual(['# one', '# two']);
  });
});
