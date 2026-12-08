import { Button, Input, Select, TextInput } from '@mantine/core';
import { spanText } from '../shared/media/RangeEditor.jsx';
import { effectiveConfidence } from './SegmentTree.jsx';

const CONFIDENCE = ['verified', 'derived', 'guessed'];

/**
 * The facts of the segment in hand: name, kind, song and confidence, its span in words, and
 * "Delete segment". Every change goes out as `onChange({ field: value })`; an empty song is null.
 * The confidence shown is the one a save writes (a hand-moved edge reads verified until another is
 * chosen here, and a choice here wins).
 */
export function SegmentFields({ segment, kinds = [], onChange, onDelete, disabled = false, deleteDisabled = false, nameRef = null }) {
  const kindData = [...new Set([...kinds, ...(segment.kind ? [segment.kind] : [])])];
  const conf = effectiveConfidence(segment);
  const confData = [...new Set([...CONFIDENCE, ...(conf ? [conf] : [])])];
  return (
    <div className="cs-fields" aria-label="Segment">
      <TextInput className="cs-fields__name" label="Name" size="xs" ref={nameRef} value={segment.name || ''} disabled={disabled}
        placeholder="What is it called?" onChange={(e) => onChange({ name: e.currentTarget.value })} />
      <Select className="cs-fields__kind" label="Kind" size="xs" data={kindData} value={segment.kind || null} disabled={disabled}
        allowDeselect={false} comboboxProps={{ withinPortal: true }} onChange={(v) => { if (v) onChange({ kind: v }); }} />
      <TextInput className="cs-fields__song" label="Song" size="xs" value={segment.song || ''} disabled={disabled}
        placeholder="song id" onChange={(e) => onChange({ song: e.currentTarget.value.trim() ? e.currentTarget.value : null })} />
      <Select className="cs-fields__conf" label="Confidence" size="xs" data={confData} value={conf} disabled={disabled}
        allowDeselect={false} comboboxProps={{ withinPortal: true }} onChange={(v) => { if (v) onChange({ confidence: v }); }} />
      <Input.Wrapper className="cs-fields__span" label="Span" size="xs">
        <span className="cs-fields__time">{spanText([segment.start, segment.end])}</span>
      </Input.Wrapper>
      <Button className="cs-fields__delete" size="xs" variant="light" color="red" disabled={disabled || deleteDisabled} onClick={onDelete}>Delete segment</Button>
    </div>
  );
}

export default SegmentFields;
