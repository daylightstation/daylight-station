import { Button, Select, TextInput } from '@mantine/core';
import { Kbd } from '../../../lib/ui/index.js';
import { fineTimecode } from '../shared/media/RangeEditor.jsx';
import { effectiveConfidence } from './SegmentTree.jsx';

const CONFIDENCE = ['verified', 'derived', 'guessed'];
const length = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? `${(b - a).toFixed(1)} s` : '–');

/**
 * The cut in hand, laid out for its job: its name first, then where it starts and ends (each with
 * the control that sets it at the playhead and that control's key), how long it runs and "Play segment",
 * "Mark as checked" (the times are right as they are) and "Split at playhead",
 * then the quieter facts (kind, song, confidence) and "Delete segment".
 *
 * Every fact change goes out as `onChange({ field: value })`; an empty song is null. The confidence
 * shown is the one a save writes (a hand-moved edge reads verified until another is chosen here,
 * and a choice here wins). `onSetIn` / `onSetOut` / `onPlayCut` are the same actions as I / O / P.
 */
export function SegmentFields({ segment, kinds = [], onChange, onDelete, onSetIn, onSetOut, onPlayCut, onSplit = null, onCheck = null, joined = false,
  disabled = false, deleteDisabled = false, nameRef = null }) {
  const kindData = [...new Set([...kinds, ...(segment.kind ? [segment.kind] : [])])];
  const conf = effectiveConfidence(segment);
  const confData = [...new Set([...CONFIDENCE, ...(conf ? [conf] : [])])];
  const edge = (label, value, onSet, key) => (
    <div className="cs-cut__edge">
      <span className="cs-cut__edge-label">{label}</span>
      <span className="cs-cut__edge-time" data-edge={label.split(' ')[0]}>{fineTimecode(value) || '–'}</span>
      <Button size="compact-xs" variant="default" disabled={disabled || !onSet} onClick={onSet}
        rightSection={<Kbd keys={key} />}>{`Set ${label.split(' ')[0].toLowerCase()}`}</Button>
    </div>
  );
  return (
    <section className="cs-cut" aria-label="Segment">
      <TextInput className="cs-cut__name" label="Name" size="md" variant="unstyled" ref={nameRef} value={segment.name || ''} disabled={disabled}
        placeholder="What is it called?" onChange={(e) => onChange({ name: e.currentTarget.value })} />
      <div className="cs-cut__times">
        {edge('In', segment.start, onSetIn, 'I')}
        {edge(joined ? 'Out (next starts)' : 'Out', segment.end, onSetOut, 'O')}
        <div className="cs-cut__edge">
          <span className="cs-cut__edge-label">Length</span>
          <span className="cs-cut__edge-time is-quiet">{length(segment.start, segment.end)}</span>
          <Button size="compact-xs" variant="filled" disabled={!onPlayCut} onClick={onPlayCut} rightSection={<Kbd keys="P" />}
            title="Plays this segment from its in point to its out point">Play segment</Button>
        </div>
      </div>
      <div className="cs-cut__actions">
        <Button size="compact-xs" variant="light" color="green" disabled={disabled || !onCheck || conf === 'verified'} onClick={onCheck} rightSection={<Kbd keys="V" />}
          title="The times are right: mark them checked by ear">{conf === 'verified' ? 'Checked by ear' : 'Mark as checked'}</Button>
        <Button size="compact-xs" variant="default" disabled={disabled || !onSplit} onClick={onSplit} rightSection={<Kbd keys="S" />}
          title="Cut this segment in two at the playhead">Split at playhead</Button>
      </div>
      <div className="cs-cut__facts">
        <Select className="cs-cut__kind" label="Kind" size="xs" data={kindData} value={segment.kind || null} disabled={disabled}
          allowDeselect={false} comboboxProps={{ withinPortal: true }} onChange={(v) => { if (v) onChange({ kind: v }); }} />
        <TextInput className="cs-cut__song" label="Song" size="xs" value={segment.song || ''} disabled={disabled}
          placeholder="song id" onChange={(e) => onChange({ song: e.currentTarget.value.trim() ? e.currentTarget.value : null })} />
        <Select className="cs-cut__conf" label="Confidence" size="xs" data={confData} value={conf} disabled={disabled}
          allowDeselect={false} comboboxProps={{ withinPortal: true }} onChange={(v) => { if (v) onChange({ confidence: v }); }} />
        <Button className="cs-cut__delete" size="xs" variant="subtle" color="red" disabled={disabled || deleteDisabled} onClick={onDelete}>Delete segment</Button>
      </div>
    </section>
  );
}

export default SegmentFields;
