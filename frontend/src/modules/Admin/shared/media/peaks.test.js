import { describe, it, expect } from 'vitest';
import { decodePeaks, waveColumns } from './peaks.js';

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const seg = (start, bins, rate = 200) => ({ start, end: start + bins.length / rate, rate, peaks: Uint8Array.from(bins) });
const flat = (n, at, v) => Array.from({ length: n }, (_, i) => (i === at ? v : 0));

describe('decodePeaks', () => {
  it('reads version 1', () => {
    expect(decodePeaks({ v: 1, start: 10, end: 11, rate: 200, peaks: b64([0, 255, 7]) })).toEqual({ start: 10, end: 11, rate: 200, peaks: Uint8Array.from([0, 255, 7]) });
  });
  it('is null for another version or a peaks field that is not a string', () => {
    expect(decodePeaks({ v: 2, start: 10, end: 11, rate: 200, peaks: 'AAAA' })).toBeNull();
    expect(decodePeaks({ v: 1, start: 10, end: 11, rate: 200, peaks: [1, 2] })).toBeNull();
    expect(decodePeaks(null)).toBeNull();
  });
});

describe('waveColumns', () => {
  it('gives each column the largest peak of its slice, ÷ 255', () => {
    const cols = waveColumns([seg(10, flat(200, 100, 255))], 10, 11, 200);
    expect(cols).toHaveLength(200);
    expect(cols[100]).toBe(1);
    expect([...cols].filter((v, i) => i !== 100).every((v) => v === 0)).toBe(true);
  });
  it('is -1 where no segment reaches', () => {
    const cols = waveColumns([seg(10, flat(200, 100, 255))], 9, 11, 200);
    expect([...cols.slice(0, 100)].every((v) => v === -1)).toBe(true);
    expect(cols[150]).toBe(1);
  });
  it('is -1 in the gap between two segments', () => {
    const cols = waveColumns([seg(10, flat(100, 0, 51)), seg(11, flat(100, 0, 102))], 10, 12, 200);
    expect(cols[0]).toBeCloseTo(0.2);
    expect(cols[25]).toBe(0);
    expect(cols[50]).toBe(-1);
    expect(cols[99]).toBe(-1);
    expect(cols[100]).toBeCloseTo(0.4);
  });
});
