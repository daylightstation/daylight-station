import './PartBreak.scss';

// Shown at the end of a part of a long lesson (lessonParts.mjs): the part counts as
// today's lesson, and the child may stop or keep going. It covers the paused video, and
// its taps stop here: the video surface under it reads a tap as play/pause.
export const PART_DONE = (part, of) => `Part ${part} of ${of} done!`;
export const PART_BODY = 'That counts as today’s lesson. You can stop here and do the next part tomorrow.';
export const PART_STOP = 'Stop for today';
export const PART_GO_ON = 'Keep going';

export default function PartBreak({ part, of, onStop, onContinue, busy = false }) {
  return (
    <section className="part-break" data-testid="part-break" role="dialog" aria-label={PART_DONE(part, of)} onClick={(e) => e.stopPropagation()}>
      <h2 className="part-break__title">{PART_DONE(part, of)}</h2>
      <p className="part-break__body">{PART_BODY}</p>
      <div className="part-break__actions">
        <button type="button" className="part-break__primary" onClick={onStop} disabled={busy}>{PART_STOP}</button>
        <button type="button" className="part-break__secondary" onClick={onContinue} disabled={busy}>{PART_GO_ON}</button>
      </div>
    </section>
  );
}
