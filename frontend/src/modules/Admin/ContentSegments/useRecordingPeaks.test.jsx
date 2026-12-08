import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { makeRecordingPeaksHook, forgetRecordingPeaks, CHUNK_SEC } from './useRecordingPeaks.js';

const body = (start, end) => ({ v: 1, start, end, rate: 10, peaks: btoa(String.fromCharCode(...new Array(Math.round((end - start) * 10)).fill(200))) });
let seen;
function Host({ hook, from, to }) { seen = hook(from, to); return null; }

beforeEach(() => { forgetRecordingPeaks(); seen = null; vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('makeRecordingPeaksHook', () => {
  it('is one stable hook per contentId', () => {
    const api = vi.fn();
    expect(makeRecordingPeaksHook('plex:1', { api })).toBe(makeRecordingPeaksHook('plex:1', { api }));
    expect(makeRecordingPeaksHook('plex:1', { api })).not.toBe(makeRecordingPeaksHook('plex:2', { api }));
  });

  it('asks for aligned windows once and caches them for the visit', async () => {
    const api = vi.fn(async (path) => { const q = new URLSearchParams(path.split('?')[1]); return body(Number(q.get('from')), Number(q.get('to'))); });
    const hook = makeRecordingPeaksHook('plex:9', { api });
    const { rerender } = render(<Host hook={hook} from={CHUNK_SEC - 10} to={CHUNK_SEC + 10} />);
    await act(async () => {});
    expect(api).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[0][0]).toBe(`api/v1/admin/content/segments/peaks?contentId=plex%3A9&from=0&to=${CHUNK_SEC}`);
    expect(seen).toHaveLength(2);
    rerender(<Host hook={hook} from={CHUNK_SEC - 5} to={CHUNK_SEC + 5} />);
    await act(async () => {});
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('polls every 3 s while pending, and stops for good on 422', async () => {
    let n = 0;
    const api = vi.fn(async () => { n += 1; if (n === 1) return { state: 'pending' }; const e = new Error('HTTP 422'); e.status = 422; throw e; });
    const hook = makeRecordingPeaksHook('plex:5', { api });
    render(<Host hook={hook} from={0} to={20} />);
    await act(async () => {});
    expect(hook.status()).toBe('pending');
    expect(api).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(3000); });
    await act(async () => {});
    expect(api).toHaveBeenCalledTimes(2);
    expect(hook.status()).toBe('none');
    expect(seen).toEqual([]);
    await act(async () => { vi.advanceTimersByTime(10000); });
    expect(api).toHaveBeenCalledTimes(2);
  });
});
