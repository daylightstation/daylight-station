/**
 * Admin -> Content -> Content Segments: the in / out points of the pieces in surround recordings,
 * new pieces, and their grouping, saved to the sidecar and work files through
 * /api/v1/admin/content/segments (ops:docs/superpowers/specs/2026-12-07-content-segments-design.md).
 * The library lists the recordings by folder; the editor is one recording.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { DaylightAPI } from '../../../lib/api.mjs';
import { LoadingState, ErrorState, EmptyState, ConfirmModal } from '../../../lib/ui/index.js';
import { previewStore } from '../../../../../__app_modules/media/media/browser/content-filter/adminWorkspace.mjs';
import { validateModel } from '../../../../../shared/contracts/content-segments/editModel.mjs';
import { RangeEditor, MIN_GAP, fineTimecode } from '../shared/media/RangeEditor.jsx';
import { PeaksContext } from '../shared/media/PeaksContext.jsx';
import { markStore, usePendingMark } from '../shared/media/markStore.js';
import { useUnsavedGuard } from '../shared/useUnsavedGuard.js';
import { setSpan, setFields, addSegment, deleteSegment, groupSegments, ungroup, renameGroup, leavesOf, neighboursOf } from './segmentTree.js';
import { SEGMENTS_API, useSegmentRecording } from './useSegmentRecording.js';
import { useRecordingPeaks } from './useRecordingPeaks.js';
import { useSegmentKeys } from './useSegmentKeys.js';
import { SegmentTree } from './SegmentTree.jsx';
import { SegmentLane } from './SegmentLane.jsx';
import { SegmentFields } from './SegmentFields.jsx';
import { SegmentPlayer } from './SegmentPlayer.jsx';
import '../ContentFilter/ContentFilterAdmin.scss'; // the timing strip's and the pending mark's styles
import './ContentSegmentsAdmin.scss';

export const editPath = (folder, file) => `/admin/content/segments/edit?folder=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`;

/** Each folder of surround recordings, its recordings with segment and confidence counts. */
export function ContentSegmentsLibrary() {
  const [state, setState] = useState({ loading: true, error: null, folders: [] });
  const [q, setQ] = useState('');
  useEffect(() => {
    let live = true;
    DaylightAPI(`${SEGMENTS_API}/folders`)
      .then((r) => { if (live) setState({ loading: false, error: null, folders: Array.isArray(r?.folders) ? r.folders : [] }); })
      .catch((error) => { if (live) setState({ loading: false, error, folders: [] }); });
    return () => { live = false; };
  }, []);
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => state.folders.map((f) => ({
    ...f,
    recordings: f.recordings.filter((r) => !needle || `${f.folder} ${r.title} ${r.file}`.toLowerCase().includes(needle)),
  })).filter((f) => f.recordings.length), [state.folders, needle]);
  if (state.loading) return <LoadingState label="recordings" rows={4} />;
  if (state.error) return <ErrorState title="The recordings did not load" message={state.error.message} />;
  if (!state.folders.length) return <EmptyState title="No recordings with segments" message="Surround sidecars that name a work file show up here." />;
  return (
    <Stack gap="sm" className="cs-library" role="region" aria-label="Content segments library">
      <Group gap="sm">
        <TextInput size="xs" aria-label="Search recordings" placeholder="Search recordings" value={q} onChange={(e) => setQ(e.currentTarget.value)} className="cs-library__search" />
        <Text size="xs" c="dimmed">Pick a recording to edit where its pieces start and end.</Text>
      </Group>
      {shown.map((f) => (
        <section key={f.folder} className="cs-folder" aria-label={f.folder}>
          <h3 className="cs-folder__name">{f.folder}</h3>
          <table className="cs-folder__table">
            <thead>
              <tr><th>Recording</th><th className="is-num">Segments</th><th className="is-num" title="How each segment's times were found">verified / derived / guessed</th><th>Notes</th></tr>
            </thead>
            <tbody>
              {f.recordings.map((r) => (
                <tr key={r.file} data-recording={r.file}>
                  <td className="cs-folder__title"><Link to={editPath(f.folder, r.file)}>{r.title || r.file}</Link></td>
                  <td className="is-num">{r.segments}</td>
                  <td className="is-num" data-confidence="">{`${r.confidence?.verified ?? 0} / ${r.confidence?.derived ?? 0} / ${r.confidence?.guessed ?? 0}`}</td>
                  <td>{r.readOnly ? <Badge size="sm" variant="outline" color="gray" tt="none">{`Read only: ${r.readOnly}`}</Badge> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {!shown.length ? <Text size="sm" c="dimmed">Nothing matches the search.</Text> : null}
    </Stack>
  );
}

const round2 = (v) => Math.round(v * 100) / 100;
export const CHANGED_TEXT = 'Changed elsewhere. Reload to see it; your edits are still here.';
export const sharedText = (files) => `This work is shared with ${files.join(', ')}; times can change here, but adding, removing or grouping must be done in the work file.`;
const WAVE_TEXT = { pending: 'Waveform: reading the audio…', none: 'No waveform for this recording.' };

/** The page: ?folder=&file= name the recording. */
export function ContentSegmentsEditor() {
  const [params] = useSearchParams();
  const folder = params.get('folder') || '';
  const file = params.get('file') || '';
  const rec = useSegmentRecording(folder, file);
  useUnsavedGuard(rec.dirty, { label: `content-segments:${folder}/${file}` });
  if (!folder || !file) return <ErrorState title="No recording named" message="Open a recording from the Content Segments list." />;
  if (rec.status === 'error' && !rec.data) return <ErrorState title="The recording did not load" message={rec.error?.message} />;
  if (!rec.data) return <LoadingState label="recording" rows={6} />;
  return <Editor key={`${folder}/${file}`} rec={rec} />;
}

/** The clock's time, read four times a second for the transport. */
function useClockText() {
  const [t, setT] = useState(null);
  useEffect(() => { const id = setInterval(() => setT(previewStore.currentTime()), 250); return () => clearInterval(id); }, []);
  return t == null ? '–' : fineTimecode(t);
}

function Editor({ rec }) {
  const { data, root, saved, setRoot } = rec;
  const readOnly = data.model.readOnly || null;
  // A work shared with other recordings: times and names change here; adding, removing and
  // grouping are refused by the server, so they are off from the start.
  const sharedBy = Array.isArray(data.sharedBy) ? data.sharedBy : [];
  const shared = sharedBy.length ? sharedText(sharedBy) : null;
  const [hand, setHand] = useState(null);
  const [run, setRun] = useState([]);
  const [activeEdge, setActiveEdge] = useState(0);
  const [pendingOut, setPendingOut] = useState(null);
  const [notice, setNotice] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [grouping, setGrouping] = useState(null); // the title being typed, or null
  const [focusName, setFocusName] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const nameRef = useRef(null);
  const mark = usePendingMark();
  const clockText = useClockText();
  const { hook: peaksHook, status: waveStatus } = useRecordingPeaks(data.contentId);
  useEffect(() => () => markStore.set(null), []);

  const leaves = useMemo(() => leavesOf(root), [root]);
  const seg = leaves.find((l) => l.id === hand) || null;
  const savedSeg = useMemo(() => leavesOf(saved).find((l) => l.id === hand) || null, [saved, hand]);
  const chapters = Array.isArray(data.chapters) ? data.chapters : [];
  const validation = useMemo(() => validateModel({ ...data.model, root }, { duration: data.duration, kinds: data.kinds || [] }), [data, root]);
  const firstError = rec.serverErrors[0] || validation.errors.find((e) => e.code !== 'read-only') || null;
  // The header carries a refusal with no row: a row error's own, or the server's sentence beside row errors.
  const headError = firstError && !firstError.id ? firstError : rec.serverErrors.find((e) => !e.id) || null;
  const canSave = !readOnly && rec.dirty && !rec.saving && validation.ok;

  // A save renumbers the segments (the file's ids are by position): re-find the hand and the run by
  // play order in the reply, so they stay on the same pieces. An id that is simply gone (a reload
  // after a delete) drops the hand.
  const remapSeq = useRef(0);
  useLayoutEffect(() => {
    const ids = new Set(leaves.map((l) => l.id));
    const fresh = rec.remap && rec.remap.seq !== remapSeq.current ? rec.remap.map : null;
    if (fresh) remapSeq.current = rec.remap.seq;
    const move = (id) => (fresh ? fresh.get(id) : id);
    setHand((h) => { if (h == null) return h; const n = move(h); return n && ids.has(n) ? n : null; });
    setRun((r) => { const n = r.map(move).filter((id) => id && ids.has(id)); return n.length === r.length && n.every((id, i) => id === r[i]) ? r : n; });
  }, [rec.remap, leaves]);
  useEffect(() => { if (focusName && seg) { nameRef.current?.focus(); setFocusName(false); } }, [focusName, seg]);

  const select = (id, { shift = false, seek = true } = {}) => {
    setNotice(null);
    if (shift && hand) {
      const a = leaves.findIndex((l) => l.id === hand);
      const b = leaves.findIndex((l) => l.id === id);
      setRun(leaves.slice(Math.min(a, b), Math.max(a, b) + 1).map((l) => l.id));
      return;
    }
    setHand(id); setRun([id]);
    markStore.set(null); setPendingOut(null);
    const l = leaves.find((x) => x.id === id);
    if (seek && l && Number.isFinite(l.start)) previewStore.seekTo(l.start);
  };

  /** Move the in-hand segment's edge to `t`, within its neighbours; a reason when it cannot. */
  const setEdge = (edge, t) => {
    if (!seg) return 'Pick a segment first.';
    if (readOnly) return `Read only: ${readOnly}`;
    if (t == null) return 'Play the recording first.';
    const v = round2(t);
    const { prev, next } = neighboursOf(root, seg.id);
    if (edge === 0 && v > seg.end - MIN_GAP) return 'The in point must come before the out point.';
    if (edge === 1 && v < seg.start + MIN_GAP) return 'The out point must come after the in point.';
    if (edge === 0 && prev && v < prev.end) return `That crosses ${prev.name || 'the segment before'}.`;
    if (edge === 1 && next && v > next.start) return `That crosses ${next.name || 'the segment after'}.`;
    setRoot((r) => setSpan(r, seg.id, edge === 0 ? [v, seg.end] : [seg.start, v]));
    setActiveEdge(edge);
    return null;
  };
  const say = (msg) => { setNotice(msg); return Boolean(msg); };
  // While a save is in flight only times and fields change: the reply renames new segments, and
  // the edits made meanwhile are carried onto it leaf by leaf (useSegmentRecording carryEdits).
  const busy = rec.saving ? 'Saving. Add, delete or group once it is done.' : null;
  const commitMark = () => {
    if (mark == null) return;
    if (readOnly) { say(`Read only: ${readOnly}`); return; }
    if (busy) { say(busy); return; }
    if (shared) { say(shared); return; }
    const now = previewStore.currentTime();
    const out = pendingOut ?? (now != null && now > mark + MIN_GAP ? round2(now) : null);
    if (out == null) { say('Press O at the end of the new segment first.'); return; }
    if (leaves.some((l) => l.start < out && mark < l.end)) { say('The new segment crosses another one. Mark it in a gap.'); return; }
    const made = addSegment(root, [mark, out]);
    setRoot(made.root);
    markStore.set(null); setPendingOut(null);
    setHand(made.id); setRun([made.id]); setNotice(null); setFocusName(true);
  };

  useSegmentKeys({
    togglePlay: () => previewStore.togglePlay(),
    playCut: () => { if (seg) previewStore.playSpan(seg.start, seg.end); },
    markIn: () => {
      const t = previewStore.currentTime();
      if (seg) { say(setEdge(0, t)); return; }
      if (readOnly) { say(`Read only: ${readOnly}`); return; }
      if (shared) { say(shared); return; }
      if (t == null) { say('Play the recording first.'); return; }
      markStore.set(round2(t)); setPendingOut(null); setNotice(null);
    },
    markOut: () => {
      const t = previewStore.currentTime();
      if (seg) { say(setEdge(1, t)); return; }
      if (mark == null) { say('Press I at the start of the new segment first.'); return; }
      if (t == null || t <= mark + MIN_GAP) { say('The out point must come after the in point.'); return; }
      setPendingOut(round2(t)); setNotice(null);
    },
    commit: commitMark,
    seekBy: (by) => previewStore.seekTo(Math.max(0, (previewStore.currentTime() ?? 0) + by)),
    toPlayhead: () => { if (seg) say(setEdge(activeEdge, previewStore.currentTime())); },
    snapChapter: () => {
      if (!seg) return;
      const marks = chapters.map((c) => c.start).filter(Number.isFinite);
      if (!marks.length) { say('This recording has no chapter marks.'); return; }
      const at = seg[activeEdge];
      say(setEdge(activeEdge, marks.reduce((best, m) => (Math.abs(m - at) < Math.abs(best - at) ? m : best), marks[0])));
    },
    remove: () => { if (seg && !readOnly) { if (busy) say(busy); else if (shared) say(shared); else setConfirmDelete(true); } },
    escape: () => {
      if (mark != null) { markStore.set(null); setPendingOut(null); return true; }
      if (hand) { setHand(null); setRun([]); return true; }
      return false;
    },
  }, { enabled: !confirmDelete && !confirmReload && grouping == null });

  const doGroup = () => {
    if (busy) { setGrouping(null); say(busy); return; }
    const next = groupSegments(root, run, grouping.trim());
    setGrouping(null);
    if (next === root) say('Those cannot be grouped: pick a run of segments next to each other in one list. Inside a group, the run must end at its last segment, since a group lists its own segments before its subgroups.');
    else setRoot(next);
  };
  const doUngroup = (gid) => { if (busy) { say(busy); return; } if (shared) { say(shared); return; } const next = ungroup(root, gid); if (next === root) say('That group cannot be lifted: a segment would land after a group.'); else setRoot(next); };
  const doRename = (gid, title) => { if (readOnly) return; setRoot((r) => renameGroup(r, gid, title)); };
  // Deleting a group's last segment takes the group with it (an empty group is not kept).
  const emptied = useMemo(() => {
    if (!seg) return [];
    const out = [];
    const walk = (nodes) => nodes.forEach((n) => {
      if (n.type !== 'group') return;
      const ls = leavesOf(n.children);
      if (ls.length === 1 && ls[0].id === seg.id) out.push(n.title || 'Untitled group');
      walk(n.children);
    });
    walk(root);
    return out;
  }, [root, seg]);
  const doDelete = () => { setConfirmDelete(false); if (busy) { say(busy); return; } setRoot((r) => deleteSegment(r, seg.id)); setHand(null); setRun([]); };

  // Revert and the banner's Reload read the files again; with edits on the page, ask first.
  const reload = () => { if (rec.dirty) setConfirmReload(true); else rec.revert(); };

  const { prev, next } = seg ? neighboursOf(root, seg.id) : { prev: null, next: null };
  const savedOf = (id) => leavesOf(saved).find((l) => l.id === id);
  const neighbours = [prev, next].filter(Boolean).map((n) => {
    const s = savedOf(n.id);
    return { id: n.id, row: n.id, span: [n.start, n.end], saved: s ? [s.start, s.end] : [n.start, n.end], editable: !readOnly, family: 'other', label: n.name };
  });
  const caption = notice || (mark != null
    ? (pendingOut != null ? `New segment ${fineTimecode(mark)}–${fineTimecode(pendingOut)}: Enter adds it, Esc drops it.` : `New segment from ${fineTimecode(mark)}: press O at its end.`)
    : WAVE_TEXT[waveStatus] || null);

  return (
    <div className="cs-page">
      <header className="cs-head">
        <Link to="/admin/content/segments" className="cs-head__back">Content Segments</Link>
        <Text component="h2" fw={700} className="cs-head__title" title={data.title}>{data.title || 'Recording'}</Text>
        {readOnly ? <span className="cs-head__readonly">{`Read only: ${readOnly}`}</span> : null}
        {rec.dirty ? <span className="cs-head__dirty">Unsaved changes</span> : null}
        {headError ? <span className="cs-head__error" role="alert">{headError.message}</span> : null}
        <span className="cs-head__spacer" />
        <Button size="xs" variant="default" onClick={reload} disabled={rec.saving || (!rec.dirty && !rec.conflict)}>Revert</Button>
        <Button size="xs" onClick={rec.save} disabled={!canSave} loading={rec.saving}>Save</Button>
      </header>
      {rec.conflict?.code === 'changed' ? (
        <div className="cs-banner" role="alert"><span>{CHANGED_TEXT}</span><Button size="compact-xs" variant="default" onClick={reload}>Reload</Button></div>
      ) : null}
      {rec.dropped ? <div className="cs-banner is-error" role="alert">Edits made while saving could not be carried over and were dropped. The page shows what was saved.</div> : null}
      {rec.status === 'error' && rec.error ? <div className="cs-banner is-error" role="alert">{`Could not reload: ${rec.error.message || 'the server did not answer'}. What you see is what was loaded before.`}</div> : null}
      {rec.conflict?.code === 'shared-work' ? <div className="cs-banner" role="alert">{sharedText(rec.conflict.sharedBy)}</div>
        : shared ? <div className="cs-banner" role="note">{shared}</div> : null}
      <div className="cs-top">
        <div className="cs-media">
          {data.contentId ? <SegmentPlayer contentId={data.contentId} /> : <div className="cs-player is-empty">No Plex video is matched to this recording.</div>}
          <div className="cs-transport">
            <Button size="compact-xs" variant="default" onClick={() => previewStore.togglePlay()} title="Space">Play / pause</Button>
            <Button size="compact-xs" variant="default" disabled={!seg} onClick={() => seg && previewStore.playSpan(seg.start, seg.end)} title="P">Play cut</Button>
            <Button size="compact-xs" variant="default" disabled={!seg || Boolean(readOnly)} onClick={() => say(setEdge(0, previewStore.currentTime()))} title="I">Set in</Button>
            <Button size="compact-xs" variant="default" disabled={!seg || Boolean(readOnly)} onClick={() => say(setEdge(1, previewStore.currentTime()))} title="O">Set out</Button>
            <span className="cs-transport__clock" aria-label="Playhead">{clockText}</span>
          </div>
          {seg ? (
            <SegmentFields segment={seg} kinds={data.kinds || []} disabled={Boolean(readOnly)} deleteDisabled={rec.saving || Boolean(shared)} nameRef={nameRef}
              onChange={(f) => setRoot((r) => setFields(r, seg.id, f))} onDelete={() => setConfirmDelete(true)} />
          ) : <div className="cs-fields is-empty">Pick a segment to name it.</div>}
        </div>
        <div className="cs-side">
          <div className="cs-side__bar">
            <Text size="xs" c="dimmed">{`${leaves.length} segments`}{run.length > 1 ? `, ${run.length} selected` : ''}</Text>
            <span className="cs-head__spacer" />
            <Button size="compact-xs" variant="default" disabled={Boolean(readOnly) || Boolean(shared) || !run.length || rec.saving} onClick={() => setGrouping('')}>Group</Button>
          </div>
          <SegmentTree root={root} saved={saved} selected={run} hand={hand} onSelect={(id, o) => select(id, o)} onUngroup={doUngroup} onRename={doRename} error={firstError?.id ? firstError : null} disabled={Boolean(readOnly) || rec.saving} structureDisabled={Boolean(readOnly) || Boolean(shared) || rec.saving} />
        </div>
      </div>
      <SegmentLane root={root} duration={data.duration} chapters={chapters} selectedId={hand} selected={run} onSelect={(id, o) => select(id, o)} />
      <div className="cs-strip">
        {seg ? (
          <PeaksContext.Provider value={peaksHook}>
            <RangeEditor key={seg.id} saving={rec.saving} span={[seg.start, seg.end]} saved={savedSeg ? [savedSeg.start, savedSeg.end] : [seg.start, seg.end]} disabled={Boolean(readOnly)}
              onChange={(s) => setRoot((r) => setSpan(r, seg.id, s))} neighbours={neighbours} onNeighbourChange={(id, s) => setRoot((r) => setSpan(r, id, s))}
              onPick={(id) => select(id, { seek: false })} minGap={MIN_GAP} activeEdge={activeEdge} onActiveEdge={setActiveEdge} onNotice={say} row={{ label: seg.name }} />
          </PeaksContext.Provider>
        ) : <div className="cs-strip__empty">Pick a segment to set its times. With none in hand, I then O marks a new one.</div>}
      </div>
      <div className="cs-caption" aria-live="polite">{caption}</div>
      <ConfirmModal opened={confirmDelete && Boolean(seg)} onClose={() => setConfirmDelete(false)} onConfirm={doDelete} title="Delete segment"
        message={`Delete "${seg?.name || 'New segment'}"${emptied.length ? ` and the group ${emptied.map((t) => `"${t}"`).join(' and ')}, which would be left empty` : ''}? Its span and confidence go with it when you save.`} confirmLabel="Delete segment" />
      <ConfirmModal opened={confirmReload} onClose={() => setConfirmReload(false)} onConfirm={() => { setConfirmReload(false); rec.revert(); }}
        title="Reload" message="Discard your edits and reload?" confirmLabel="Discard and reload" />
      <ConfirmModal opened={grouping != null} onClose={() => setGrouping(null)} onConfirm={doGroup} title="Group segments" confirmLabel="Group"
        confirmDisabled={!grouping?.trim()} message={`${run.length === 1 ? '1 segment' : `${run.length} segments`} into a new group.`}>
        <TextInput label="Group title" data-autofocus value={grouping ?? ''} onChange={(e) => setGrouping(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && grouping?.trim()) { e.preventDefault(); doGroup(); } }} />
      </ConfirmModal>
    </div>
  );
}

