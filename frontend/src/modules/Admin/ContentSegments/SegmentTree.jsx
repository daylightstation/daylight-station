import { useMemo, useState } from 'react';
import { UnstyledButton } from '@mantine/core';
import { IconCircleCheckFilled, IconCircleHalf2, IconHelpCircle, IconCircleDashed, IconPlus } from '@tabler/icons-react';
import { leavesOf } from './segmentTree.js';

/** m:ss.s, or m:ss.ss when the time was set finer (a hand-set edge), or h:mm:ss from an hour. */
export function listTime(t) {
  if (!Number.isFinite(t)) return '–';
  const fine = Math.round(t * 100) % 10 !== 0;
  const digits = fine ? 2 : 1;
  const m = Math.floor(t / 60);
  const s = (t - m * 60).toFixed(digits);
  const ss = Number(s) < 10 ? `0${s}` : s;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * How a segment's times were found, as the icon the list and the legend share (owner, 2026-12-07:
 * "turn those into icons and give me a legend"): checked by ear, one signal (a chapter mark or
 * subtitles), or guessed from order and length. The words are the plain-language meaning; the
 * file's own values (verified / derived / guessed) stay in the Confidence field.
 */
export const CONFIDENCE_MARKS = {
  verified: { Icon: IconCircleCheckFilled, word: 'Checked by ear' },
  derived: { Icon: IconCircleHalf2, word: 'One signal' },
  guessed: { Icon: IconHelpCircle, word: 'Guessed' },
};
export function ConfidenceMark({ value, size = 16 }) {
  const m = CONFIDENCE_MARKS[value];
  const Icon = m?.Icon || IconCircleDashed;
  const word = m?.word || 'Not marked';
  return <span className={`cs-mark is-${m ? value : 'other'}`} data-conf={value || ''} title={word} aria-label={word} role="img"><Icon size={size} stroke={1.8} aria-hidden="true" /></span>;
}
export function ConfidenceLegend() {
  return (
    <span className="cs-legend" aria-label="What the icons mean">
      {Object.entries(CONFIDENCE_MARKS).map(([k, m]) => <span key={k} className="cs-legend__item"><ConfidenceMark value={k} size={14} />{m.word}</span>)}
    </span>
  );
}
/** The confidence a save will write: a hand-moved edge makes it verified unless one was chosen. */
export const effectiveConfidence = (l) => (l.handSet && !l.confidenceSet ? 'verified' : l.confidence || null);
const FIELDS = ['start', 'end', 'name', 'kind', 'song', 'confidence'];
const changed = (a, b) => !b || FIELDS.some((k) => a[k] !== b[k]);

/**
 * The recording's segments as a list: groups as collapsible headers (with Rename and Ungroup),
 * segments in play order (the root as it stands; within a group its own segments, then its child
 * groups, as the reader plays them) with number, name, span and confidence letter. A click puts a
 * segment in hand; Shift-click extends the selection to a run. A changed row carries a dot; `error`
 * ({ id, message }) shows on its row. A group's title is renamed in place: Enter keeps it, Esc
 * drops it.
 */
export function SegmentTree({ root, saved, selected = [], hand = null, onSelect, onUngroup = () => {}, onRename = () => {}, error = null, disabled = false, structureDisabled = disabled,
  gaps = [], onAddGap = null, onMenu = null }) {
  const gapAfter = useMemo(() => new Map(gaps.filter((g) => g.before).map((g) => [g.before.id, g])), [gaps]);
  const head = gaps.find((g) => !g.before) || null;
  const gapRow = (g, depth) => (
    <li key={`gap:${g.start}`} className="cs-gap" role="presentation" style={{ '--cs-depth': depth }}>
      <span className="cs-gap__what">{`Nothing marked ${listTime(g.start)}–${listTime(g.end)}`}</span>
      {onAddGap ? (
        <UnstyledButton type="button" className="cs-gap__add" disabled={structureDisabled} onClick={() => onAddGap(g)}>
          <IconPlus size={14} stroke={2} aria-hidden="true" />Add segment
        </UnstyledButton>
      ) : null}
    </li>
  );
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [renaming, setRenaming] = useState(null); // { id, title } while a title is being typed
  const finishRename = () => {
    if (!renaming) return;
    const title = renaming.title.trim();
    setRenaming(null);
    if (title) onRename(renaming.id, title);
  };
  const number = useMemo(() => new Map(leavesOf(root).map((l, i) => [l.id, i + 1])), [root]);
  const before = useMemo(() => new Map(leavesOf(saved || []).map((l) => [l.id, l])), [saved]);
  const sel = new Set(selected);
  const toggle = (id) => setCollapsed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const leaf = (l, depth) => {
    const conf = effectiveConfidence(l);
    const dirty = changed(l, before.get(l.id));
    const err = error?.id === l.id ? error.message : null;
    const gap = gapAfter.get(l.id);
    return [(
      <li key={l.id} role="option" aria-selected={sel.has(l.id)} data-row-id={l.id} data-end={String(l.end)} data-dirty={String(dirty)}
        className={`cs-row${sel.has(l.id) ? ' is-selected' : ''}${l.id === hand ? ' is-hand' : ''}${err ? ' has-error' : ''}`} style={{ '--cs-depth': depth }}
        title={`${l.name || 'New segment'} ${listTime(l.start)}–${listTime(l.end)}`}
        onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}
        onClick={(e) => onSelect(l.id, { shift: e.shiftKey })}
        onContextMenu={onMenu ? (e) => { e.preventDefault(); onMenu(l.id, { x: e.clientX, y: e.clientY }); } : undefined}>
        <span className="cs-row__dirty" aria-label={dirty ? 'Changed' : undefined}>{dirty ? '●' : ''}</span>
        <span className="cs-row__n">{number.get(l.id)}</span>
        <span className="cs-row__name">{l.name || <em>New segment</em>}</span>
        <span className="cs-row__span">{listTime(l.start)}–{listTime(l.end)}</span>
        <span className="cs-row__conf"><ConfidenceMark value={conf} /></span>
        {err ? <span className="cs-row__error" role="alert">{err}</span> : null}
      </li>
    ), gap ? gapRow(gap, depth) : null];
  };
  const group = (g, depth) => {
    const shut = collapsed.has(g.id);
    const count = leavesOf(g.children).length;
    const editing = renaming?.id === g.id && !disabled;
    return (
      <li key={g.id} className="cs-group" role="presentation">
        <div className={`cs-group__head${error?.id === g.id ? ' has-error' : ''}`} data-group-id={g.id} style={{ '--cs-depth': depth }}
          onContextMenu={onMenu ? (e) => { e.preventDefault(); onMenu(g.id, { x: e.clientX, y: e.clientY, group: true, rename: () => setRenaming({ id: g.id, title: g.title || '' }) }); } : undefined}>
          <UnstyledButton type="button" className="cs-group__toggle" aria-expanded={!shut} aria-label={`${shut ? 'Expand' : 'Collapse'} ${g.title || 'group'}`} onClick={() => toggle(g.id)}>
            {shut ? '▸' : '▾'}
          </UnstyledButton>
          {editing ? (
            <input className="cs-group__rename" aria-label="Group title" autoFocus value={renaming.title}
              onChange={(e) => setRenaming({ id: g.id, title: e.currentTarget.value })}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') { e.preventDefault(); finishRename(); }
                else if (e.key === 'Escape') { e.preventDefault(); setRenaming(null); }
              }}
              onBlur={() => setRenaming(null)} />
          ) : <span className="cs-group__title">{g.title || <em>Untitled group</em>}</span>}
          <span className="cs-group__count">{count === 1 ? '1 segment' : `${count} segments`}</span>
          {editing ? null : (
            <UnstyledButton type="button" className="cs-group__rename-btn" disabled={disabled} aria-label={`Rename ${g.title || 'group'}`}
              onClick={() => setRenaming({ id: g.id, title: g.title || '' })}>Rename</UnstyledButton>
          )}
          <UnstyledButton type="button" className="cs-group__ungroup" disabled={structureDisabled} onClick={() => onUngroup(g.id)}>Ungroup</UnstyledButton>
          {error?.id === g.id ? <span className="cs-row__error" role="alert">{error.message}</span> : null}
        </div>
        {shut ? null : <ul role="presentation" className="cs-tree__list">{list(g.children, depth + 1)}</ul>}
      </li>
    );
  };
  // Inside a group: its own segments, then its child groups (the reader's order). The root: as it stands.
  const list = (nodes, depth) => (depth === 0
    ? nodes.map((n) => (n.type === 'group' ? group(n, depth) : leaf(n, depth)))
    : [...nodes.filter((n) => n.type === 'segment').map((l) => leaf(l, depth)), ...nodes.filter((n) => n.type === 'group').map((g) => group(g, depth))]);
  return (
    <ul className="cs-tree" role="listbox" aria-label="Segments" aria-multiselectable="true">
      {head ? gapRow(head, 0) : null}
      {list(root, 0)}
    </ul>
  );
}

export default SegmentTree;
