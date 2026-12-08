import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import fixture from '../../../../../shared/contracts/content-segments/__fixtures__/1995.model.json';
import { useSegmentRecording, conflictOf } from './useSegmentRecording.js';
import { setSpan } from './segmentTree.js';

const rec = (model = fixture, v = 'v1') => ({ model, contentId: 'plex:1', title: 'T', kinds: ['song'], versions: { sidecar: `s${v}`, work: `w${v}` }, sharedBy: [], chapters: [], duration: 2290 });

describe('useSegmentRecording', () => {
  it('loads, edits, saves, and takes the new versions', async () => {
    const api = vi.fn(async (path, body, method) => (method === 'PUT' ? rec(body.model, 'v2') : rec()));
    const { result } = renderHook(() => useSegmentRecording('a/b', 'c.yml', { api }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(api.mock.calls[0][0]).toBe('api/v1/admin/content/segments/recording?folder=a%2Fb&file=c.yml');
    act(() => result.current.setRoot((r) => setSpan(r, 's0', [0, 160])));
    expect(result.current.dirty).toBe(true);
    await act(async () => { await result.current.save(); });
    expect(api.mock.calls[1][2]).toBe('PUT');
    expect(api.mock.calls[1][1].versions).toEqual({ sidecar: 'sv1', work: 'wv1' });
    expect(result.current.data.versions.sidecar).toBe('sv2');
    expect(result.current.dirty).toBe(false);
  });
  it('a 400 invalid keeps the edit and carries the server\'s errors', async () => {
    const api = vi.fn(async (path, body, method) => {
      if (method !== 'PUT') return rec();
      const e = new Error('HTTP 400'); e.status = 400; e.body = { code: 'invalid', errors: [{ id: 's0', code: 'x', message: 'Nope.' }] }; throw e;
    });
    const { result } = renderHook(() => useSegmentRecording('a', 'b', { api }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setRoot((r) => setSpan(r, 's0', [0, 160])));
    await act(async () => { await result.current.save(); });
    expect(result.current.dirty).toBe(true);
    expect(result.current.serverErrors).toEqual([{ id: 's0', code: 'x', message: 'Nope.' }]);
  });
});

describe('conflictOf', () => {
  it('reads the code from the body, or from the message when the body was too big to attach', () => {
    expect(conflictOf(Object.assign(new Error('x'), { status: 409, body: { code: 'shared-work', sharedBy: ['a'] } }))).toEqual({ code: 'shared-work', sharedBy: ['a'] });
    expect(conflictOf(Object.assign(new Error('HTTP 409: Conflict - {"code":"changed","error":"x","current":{'), { status: 409 }))).toEqual({ code: 'changed', sharedBy: [] });
    expect(conflictOf(Object.assign(new Error('HTTP 500'), { status: 500 }))).toBeNull();
  });
});
