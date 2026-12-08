import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import fixture from '../../../../../shared/contracts/content-segments/__fixtures__/1995.model.json';
import { useSegmentRecording, conflictOf, carryEdits, idMapOf, saveErrorsOf } from './useSegmentRecording.js';
import { setSpan, setFields, addSegment, leavesOf } from './segmentTree.js';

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

describe('saveErrorsOf', () => {
  const http = (status, body, withBody = true) => {
    const e = new Error(`HTTP ${status}: Bad Request - ${JSON.stringify(body)}`); e.status = status;
    if (withBody) e.body = body;
    return e;
  };
  it('shows the server\'s sentence for unsupported / unreadable, not the raw JSON', () => {
    expect(saveErrorsOf(http(400, { code: 'unsupported', error: 'spans are not a block list' })))
      .toEqual([{ id: null, code: 'unsupported', message: 'Not saved: spans are not a block list' }]);
    expect(saveErrorsOf(http(422, { code: 'unreadable', error: 'x.yml is not readable YAML: bad' }, false))[0].message)
      .toBe('Not saved: x.yml is not readable YAML: bad');
  });
  it('invalid: the row errors first, then the server\'s sentence for the header', () => {
    expect(saveErrorsOf(http(400, { code: 'invalid', error: 'The edit does not validate', errors: [{ id: 's1', code: 'overlap', message: 'Overlaps.' }] })))
      .toEqual([{ id: 's1', code: 'overlap', message: 'Overlaps.' }, { id: null, code: 'invalid', message: 'Not saved: The edit does not validate' }]);
    expect(saveErrorsOf(http(400, { code: 'invalid', error: 'versions and model required', errors: [] })))
      .toEqual([{ id: null, code: 'invalid', message: 'Not saved: versions and model required' }]);
  });
  it('anything else keeps the plain message', () => {
    expect(saveErrorsOf(new Error('Network error: down'))[0].message).toBe('Not saved: Network error: down');
  });
});

describe('a save in flight', () => {
  it('keeps an edit made before the PUT answers, and the page stays dirty', async () => {
    let answer;
    const api = vi.fn((path, body, method) => (method === 'PUT' ? new Promise((r) => { answer = () => r(rec(body.model, 'v2')); }) : Promise.resolve(rec())));
    const { result } = renderHook(() => useSegmentRecording('a', 'b', { api }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setRoot((r) => setSpan(r, 's0', [0, 160])));
    let saving;
    act(() => { saving = result.current.save(); });
    expect(result.current.saving).toBe(true);
    act(() => result.current.setRoot((r) => setFields(r, 's2', { name: 'Joy' })));
    await act(async () => { answer(); await saving; });
    const leaves = leavesOf(result.current.root);
    expect(leaves[0]).toMatchObject({ id: 's0', end: 160 });
    expect(leaves[2].name).toBe('Joy');
    expect(result.current.data.versions.sidecar).toBe('sv2');
    expect(leavesOf(result.current.saved)[2].name).toBe('Joy to the World');
    expect(result.current.dirty).toBe(true);
  });
  it('a failed reload keeps the data and says why', async () => {
    let fail = false;
    const api = vi.fn(async () => { if (fail) throw new Error('offline'); return rec(); });
    const { result } = renderHook(() => useSegmentRecording('a', 'b', { api }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    fail = true;
    await act(async () => { await result.current.revert(); });
    expect(result.current.status).toBe('error');
    expect(result.current.error.message).toBe('offline');
    expect(result.current.data).toBeTruthy();
  });
});

describe('fix round 2', () => {
  // The server's reply numbers the segments by play order (s<i>), as the writer's toEditModel does.
  const renumber = (model) => { const m = JSON.parse(JSON.stringify(model)); leavesOf(m.root).forEach((l, i) => { l.id = `s${i}`; l.origin = i; }); return m; };
  it('a structural edit during the save cannot be carried: the reply wins and the page says so', async () => {
    let answer;
    const api = vi.fn((path, body, method) => (method === 'PUT' ? new Promise((r) => { answer = () => r(rec(renumber(body.model), 'v2')); }) : Promise.resolve(rec())));
    const { result } = renderHook(() => useSegmentRecording('a', 'b', { api }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setRoot((r) => setSpan(r, 's0', [0, 160])));
    let saving;
    act(() => { saving = result.current.save(); });
    act(() => result.current.setRoot((r) => addSegment(r, [2283, 2289]).root));
    await act(async () => { answer(); await saving; });
    expect(leavesOf(result.current.root)).toHaveLength(11);
    expect(result.current.root).toBe(result.current.saved);
    expect(result.current.dropped).toBe(true);
    act(() => result.current.setRoot((r) => setSpan(r, 's0', [0, 161])));
    expect(result.current.dropped).toBe(false);
  });
  it('publishes the sent -> reply id map after a save', async () => {
    const api = vi.fn(async (path, body, method) => (method === 'PUT' ? rec(renumber(body.model), 'v2') : rec()));
    const { result } = renderHook(() => useSegmentRecording('a', 'b', { api }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    act(() => result.current.setRoot((r) => addSegment(r, [165, 167]).root));
    await act(async () => { await result.current.save(); });
    expect(result.current.remap.map.get('s5')).toBe('s6');
    expect(result.current.remap.map.get('n1')).toBe('s1');
  });
  it('an edit clears a failed reload\'s error', async () => {
    let fail = false;
    const api = vi.fn(async () => { if (fail) throw new Error('offline'); return rec(); });
    const { result } = renderHook(() => useSegmentRecording('a', 'b', { api }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    fail = true;
    await act(async () => { await result.current.revert(); });
    expect(result.current.error).toBeTruthy();
    act(() => result.current.setRoot((r) => setSpan(r, 's0', [0, 160])));
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });
  it('another recording starts empty, and a failed load of it shows no stale data', async () => {
    const api = vi.fn(async (path) => { if (path.includes('file=two')) throw new Error('gone'); return rec(); });
    const { result, rerender } = renderHook(({ f }) => useSegmentRecording('a', f, { api }), { initialProps: { f: 'one' } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ f: 'two' });
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.data).toBeNull();
    expect(result.current.root).toBeNull();
  });
});

describe('carryEdits', () => {
  it('carries a flag-only change (a confidence chosen at its current value)', () => {
    const sent = fixture.root;
    const current = setFields(sent, 's2', { confidence: 'derived' });
    const out = carryEdits(sent, current, JSON.parse(JSON.stringify(sent)));
    expect(leavesOf(out)[2]).toMatchObject({ confidence: 'derived', confidenceSet: true });
    expect(leavesOf(out)[1].confidenceSet).toBe(false);
  });
  it('carries handSet for a segment whose edge was set', () => {
    const sent = fixture.root;
    const current = setSpan(sent, 's3', [574.5, 749]);
    const out = carryEdits(sent, current, JSON.parse(JSON.stringify(sent)));
    expect(leavesOf(out)[3]).toMatchObject({ end: 749, handSet: true });
  });
  it('idMapOf pairs ids by play order', () => {
    expect(idMapOf(fixture.root, fixture.root).get('s4')).toBe('s4');
  });
  it('moves the in-flight edits onto the reply by play order, under the reply\'s ids', () => {
    const { root: sent, id } = addSegment(fixture.root, [2283, 2289]);
    expect(id).toMatch(/^n/);
    const current = setFields(setSpan(sent, id, [2283, 2288]), id, { name: 'Encore' });
    const reply = JSON.parse(JSON.stringify(sent).replace(`"${id}"`, '"s11"'));
    const out = carryEdits(sent, current, reply);
    expect(leavesOf(out).at(-1)).toMatchObject({ id: 's11', end: 2288, name: 'Encore', handSet: true });
    expect(carryEdits(sent, fixture.root, reply)).toBeNull();
  });
});

describe('conflictOf', () => {
  it('reads the code from the body, or from the message when the body was too big to attach', () => {
    expect(conflictOf(Object.assign(new Error('x'), { status: 409, body: { code: 'shared-work', sharedBy: ['a'] } }))).toEqual({ code: 'shared-work', sharedBy: ['a'] });
    expect(conflictOf(Object.assign(new Error('HTTP 409: Conflict - {"code":"changed","error":"x","current":{'), { status: 409 }))).toEqual({ code: 'changed', sharedBy: [] });
    expect(conflictOf(Object.assign(new Error('HTTP 500'), { status: 500 }))).toBeNull();
  });
});
