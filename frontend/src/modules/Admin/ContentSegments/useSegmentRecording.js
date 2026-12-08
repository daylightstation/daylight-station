import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DaylightAPI } from '../../../lib/api.mjs';
import { isDirty } from './segmentTree.js';

export const SEGMENTS_API = 'api/v1/admin/content/segments';
export const recordingPath = (folder, file) => `${SEGMENTS_API}/recording?folder=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`;

/**
 * A 409's code and the files sharing the work. The API client attaches a parsed body only up to
 * 4 KB, and a `changed` refusal carries the whole current model, so the code is also read from the
 * message (the body's first field).
 */
export function conflictOf(err) {
  if (err?.status !== 409) return null;
  const code = err.body?.code || /"code"\s*:\s*"([\w-]+)"/.exec(String(err.message || ''))?.[1] || null;
  if (!code) return null;
  return { code, sharedBy: Array.isArray(err.body?.sharedBy) ? err.body.sharedBy : [] };
}

/**
 * One recording's edit state: the server's answer (`data`: model, versions, kinds, chapters,
 * duration, ...), the tree being edited (`root`) against the one loaded (`saved`), and a save that
 * sends `{ versions, model }`. A 409 or 400 keeps the edit: `conflict` / `serverErrors` say why.
 * `revert()` reads the files again and drops the edit.
 */
export function useSegmentRecording(folder, file, { api = DaylightAPI } = {}) {
  const [state, setState] = useState({ status: 'loading', error: null, data: null, saved: null, root: null });
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(null);
  const [serverErrors, setServerErrors] = useState([]);
  const path = recordingPath(folder || '', file || '');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const adopt = (data) => setState({ status: 'ready', error: null, data, saved: data.model.root, root: data.model.root });
  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? s.status : 'loading', error: null }));
    try {
      const data = await api(path);
      if (!live.current) return;
      if (!data?.model) throw new Error('The recording came back without a model.');
      adopt(data);
      setConflict(null);
      setServerErrors([]);
    } catch (error) {
      if (live.current) setState((s) => ({ ...s, status: 'error', error }));
    }
  }, [api, path]);
  useEffect(() => { if (folder && file) load(); }, [load, folder, file]);

  const setRoot = useCallback((fn) => {
    setServerErrors((e) => (e.length ? [] : e)); // the server's verdict was on the edit before this one
    setState((s) => {
      if (!s.root) return s;
      const next = typeof fn === 'function' ? fn(s.root) : fn;
      return next === s.root ? s : { ...s, root: next };
    });
  }, []);

  const rootRef = useRef(state.root);
  rootRef.current = state.root;
  const dataRef = useRef(state.data);
  dataRef.current = state.data;
  const save = useCallback(async () => {
    const data = dataRef.current;
    if (!data) return false;
    setSaving(true);
    try {
      const reply = await api(path, { versions: data.versions, model: { ...data.model, root: rootRef.current } }, 'PUT');
      if (!live.current) return false;
      adopt(reply);
      setConflict(null);
      setServerErrors([]);
      return true;
    } catch (err) {
      if (!live.current) return false;
      const c = conflictOf(err);
      if (c) setConflict(c);
      else if (err?.status === 400 && Array.isArray(err.body?.errors)) setServerErrors(err.body.errors);
      else setServerErrors([{ id: null, code: 'save-failed', message: `Not saved: ${err?.message || 'the server did not answer'}` }]);
      return false;
    } finally {
      if (live.current) setSaving(false);
    }
  }, [api, path]);

  const dirty = useMemo(() => Boolean(state.saved && state.root && isDirty(state.saved, state.root)), [state.saved, state.root]);
  return { ...state, dirty, saving, conflict, serverErrors, setRoot, save, revert: load };
}

export default useSegmentRecording;
