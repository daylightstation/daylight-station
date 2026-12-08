// dateCellActions.js — what the date cells of a table can ask of it: emit a
// cell edit, and move editing along a row with Tab.
import { useEffect, useMemo, useRef, useState } from 'react';

/** The next editable column from `key` in `direction` (1 or -1), or null. */
function editableNeighbor(columns, key, direction) {
  const index = columns.findIndex((column) => column.key === key);
  if (index < 0) return null;
  for (let next = index + direction; next >= 0 && next < columns.length; next += direction) {
    const column = columns[next];
    if (!column.readOnly && !column.skipped) return column.key;
  }
  return null;
}

/**
 * Tab along a row. The actions object is created once, so the date cells that
 * receive it never re-render because of it; the pending open request lives in
 * its own state and is cleared as soon as the target cell has opened, or
 * when its date is no longer shown.
 */
export function useDateCellActions(columns, emit) {
  const [request, setRequest] = useState(null);
  const latest = useRef({ columns, emit });
  latest.current = { columns, emit };
  const counter = useRef(0);
  const actions = useMemo(() => {
    const neighbor = (key, direction) => {
      const current = latest.current.columns;
      return current ? editableNeighbor(current, key, direction) : null;
    };
    return {
      update: (itemUid, column, changes) => latest.current.emit({ type: 'update-cell', itemUid, column, changes }),
      neighbor,
      tabOut: (itemUid, key, direction) => {
        const column = neighbor(key, direction);
        if (!column) return;
        counter.current += 1;
        setRequest({ itemUid, column, nonce: counter.current });
      },
      opened: (nonce) => setRequest((pending) => (pending?.nonce === nonce ? null : pending)),
    };
  }, []);
  // A request whose date is no longer shown can never be carried out: drop it
  // rather than let it open that cell if the date comes back.
  useEffect(() => {
    if (!request) return;
    if (columns?.some((column) => column.key === request.column)) return;
    setRequest(null);
  }, [columns, request]);
  return { actions, request };
}

