import './ds.scss';

const TONES = new Set(['success', 'info', 'warning', 'danger', 'accent', 'neutral']);

/**
 * How a whole divides into parts, as one bar: each part's width is its share of the total, in its
 * tone (success, info, warning, danger, accent or neutral). Parts with no value take no space. The
 * bar reads as one sentence to assistive technology ("5 derived, 6 guessed of 11"), built from
 * each part's label, so the label carries the meaning and the colour only repeats it.
 * An empty whole draws an empty track.
 */
export function ProportionBar({ parts = [], total: given = null, label = null, className = '' }) {
  const shown = parts.filter((p) => Number(p.value) > 0);
  const total = given ?? shown.reduce((n, p) => n + Number(p.value), 0);
  const sentence = label ?? (shown.length
    ? `${shown.map((p) => `${p.value} ${p.label}`).join(', ')} of ${total}`
    : 'nothing yet');
  return (
    <span className={`ds-proportion ${className}`.trim()} role="img" aria-label={sentence} title={sentence}>
      {total > 0 ? shown.map((p) => (
        <span key={p.label} className={`ds-proportion__part is-${TONES.has(p.tone) ? p.tone : 'neutral'}`}
          style={{ flexGrow: Number(p.value) }} />
      )) : null}
    </span>
  );
}

export default ProportionBar;
