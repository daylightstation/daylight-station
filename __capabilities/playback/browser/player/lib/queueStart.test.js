import { describe, expect, it } from 'vitest';
import { queueStartIndex, queueRequestQuery } from './queueStart.js';

describe('queueStartIndex', () => {
  it('is the answer startIndex when it is inside the queue', () => {
    expect(queueStartIndex({ startIndex: 2 }, 5)).toBe(2);
  });
  it('is 0 for a show or music answer (no startIndex), or one out of range', () => {
    expect(queueStartIndex({}, 5)).toBe(0);
    expect(queueStartIndex(null, 5)).toBe(0);
    expect(queueStartIndex({ startIndex: 5 }, 5)).toBe(0);
    expect(queueStartIndex({ startIndex: -1 }, 5)).toBe(0);
    expect(queueStartIndex({ startIndex: '2' }, 5)).toBe(0);
  });
});

describe('queueRequestQuery', () => {
  it('asks the queue route to start at the handed-off item', () => {
    expect(queueRequestQuery({ startItem: 'talk:ldsgc/ldsgc202510/25' })).toBe('?start=talk%3Aldsgc%2Fldsgc202510%2F25');
    expect(queueRequestQuery({ shuffle: true, startItem: 'plex:9' })).toBe('?shuffle=true&start=plex%3A9');
  });
  it('is empty with nothing to say, and shuffle alone as before', () => {
    expect(queueRequestQuery()).toBe('');
    expect(queueRequestQuery({ startItem: '  ' })).toBe('');
    expect(queueRequestQuery({ shuffle: true })).toBe('?shuffle=true');
  });
});
