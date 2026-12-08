import './ds.scss';

/**
 * A keyboard key as it is printed on the key: "I", "Space", "Shift". Keys pressed together are
 * passed as an array and joined with a plus sign. Purely visual: the shortcut itself belongs to
 * the feature (useHotkey or its own key hook), and the control it triggers keeps its own name.
 */
export function Kbd({ keys, className = '' }) {
  const list = Array.isArray(keys) ? keys : [keys];
  return (
    <span className={`ds-kbd-combo ${className}`.trim()}>
      {list.map((k, i) => (
        <span key={`${k}:${i}`} className="ds-kbd-combo__part">
          {i ? <span className="ds-kbd-combo__plus" aria-hidden="true">+</span> : null}
          <kbd className="ds-kbd">{k}</kbd>
        </span>
      ))}
    </span>
  );
}

export default Kbd;
