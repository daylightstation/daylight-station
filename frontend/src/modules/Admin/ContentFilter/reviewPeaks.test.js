// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { usePeaks, reviewPeaks } from './reviewPeaks.js';

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const seg = (start, bins, rate = 200) => ({ start, end: start + bins.length / rate, rate, peaks: Uint8Array.from(bins) });
const flat = (n, at, v) => Array.from({ length: n }, (_, i) => (i === at ? v : 0));

afterEach(() => reviewPeaks.setClips(null, []));

describe('usePeaks', () => {
  const clip = (name, start, end, peaksUrl = `/p/${name}`) => ({ name, start, end, url: `/c/${name}.mp4`, ...(peaksUrl ? { peaksUrl } : {}) });
  const body = (start, end) => ({ v: 1, start, end, rate: 200, peaks: b64(flat((end - start) * 200, 0, 200)) });

  it('fetches only the clips that overlap the window', async () => {
    const api = vi.fn(async (url) => (url === '/p/a' ? body(0, 10) : body(100, 110)));
    reviewPeaks.setClips('42', [clip('a', 0, 10), clip('b', 100, 110)]);
    const { result } = renderHook(() => usePeaks(2, 8, { api }));
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(api.mock.calls.map((c) => c[0])).toEqual(['/p/a']);
    expect(result.current[0].start).toBe(0);
  });

  it('fetches nothing for clips without a peaksUrl', async () => {
    const api = vi.fn(async () => body(0, 10));
    reviewPeaks.setClips('42', [clip('a', 0, 10, null)]);
    const { result } = renderHook(() => usePeaks(0, 10, { api }));
    await act(async () => { await Promise.resolve(); });
    expect(api).not.toHaveBeenCalled();
    expect(result.current).toEqual([]);
  });

  it('keeps a loaded clip for the visit and never asks again after a failure', async () => {
    const api = vi.fn(async (url) => { if (url === '/p/b') throw new Error('404'); return body(0, 10); });
    reviewPeaks.setClips('42', [clip('a', 0, 10), clip('b', 100, 110)]);
    const { result, rerender } = renderHook(({ w }) => usePeaks(w[0], w[1], { api }), { initialProps: { w: [100, 105] } });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    rerender({ w: [0, 5] });
    await waitFor(() => expect(result.current).toHaveLength(1));
    rerender({ w: [101, 106] });
    rerender({ w: [102, 107] });
    rerender({ w: [0, 5] });
    expect(api.mock.calls.map((c) => c[0])).toEqual(['/p/b', '/p/a']);
  });

  it('a clip list that arrives again does not refetch what it has', async () => {
    const api = vi.fn(async () => body(0, 10));
    reviewPeaks.setClips('42', [clip('a', 0, 10)]);
    const { result } = renderHook(() => usePeaks(0, 10, { api }));
    await waitFor(() => expect(result.current).toHaveLength(1));
    act(() => reviewPeaks.setClips('42', [clip('a', 0, 10)]));
    expect(api).toHaveBeenCalledTimes(1);
    expect(result.current).toHaveLength(1);
  });
});
