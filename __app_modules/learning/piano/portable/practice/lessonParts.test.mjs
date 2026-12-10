// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { lessonParts, partCreditPercent, partIndexAt, newlyCreditedParts } from './lessonParts.mjs';

test('a lesson at or under the limit is one part', () => {
  assert.equal(lessonParts(12 * 60, 12).count, 1);
  assert.equal(lessonParts(8 * 60, 12).count, 1);
});

test('no limit, or no length known, is one part', () => {
  assert.equal(lessonParts(40 * 60, null).count, 1);
  assert.equal(lessonParts(40 * 60, 0).count, 1);
  assert.equal(lessonParts(0, 12).count, 1);
  assert.equal(lessonParts(undefined, 12).count, 1);
});

test('a longer lesson splits into equal parts, none over the limit', () => {
  const p17 = lessonParts(17 * 60, 12);
  assert.equal(p17.count, 2);
  assert.deepEqual(p17.parts, [{ startPct: 0, endPct: 50 }, { startPct: 50, endPct: 100 }]);
  const p32 = lessonParts(32 * 60, 12);
  assert.equal(p32.count, 3);
  assert.ok(Math.abs(p32.parts[1].endPct - 200 / 3) < 1e-9);
  assert.ok((32 / 3) <= 12);
});

test('a part counts as watched at the threshold of its own span', () => {
  const { parts } = lessonParts(17 * 60, 12);
  assert.equal(partCreditPercent(parts[0], 90), 45);
  assert.equal(partCreditPercent(parts[1], 90), 95);
});

test('the part a position falls in', () => {
  const { parts } = lessonParts(17 * 60, 12);
  assert.equal(partIndexAt(parts, 0), 0);
  assert.equal(partIndexAt(parts, 49.9), 0);
  assert.equal(partIndexAt(parts, 50), 1);
  assert.equal(partIndexAt(parts, 100), 1);
});

test('parts newly crossed: every non-last part whose mark is passed and is not yet credited', () => {
  const split = lessonParts(32 * 60, 12);
  assert.deepEqual(newlyCreditedParts(split, 20, 90, []), []);
  assert.deepEqual(newlyCreditedParts(split, 31, 90, []), [0]);
  assert.deepEqual(newlyCreditedParts(split, 70, 90, [0]), [1]);
  assert.deepEqual(newlyCreditedParts(split, 70, 90, []), [0, 1]);
  // The last part is the whole lesson's credit, never a part credit.
  assert.deepEqual(newlyCreditedParts(split, 100, 90, [0, 1]), []);
  assert.deepEqual(newlyCreditedParts(lessonParts(8 * 60, 12), 100, 90, []), []);
});
