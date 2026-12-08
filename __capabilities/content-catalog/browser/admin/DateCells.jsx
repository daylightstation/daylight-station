// DateCells.jsx — the Input cells of a row in a table with date columns
// (ListDraftEditor `columns`). Each cell shows a light card with its "on this
// date" checkbox; the full editor (ContentCombobox, app parameter picker,
// auto-resolve) mounts only while that one cell is being edited.
import React, { createContext, memo, useCallback, useContext, useEffect, useState } from 'react';
import { Checkbox, UnstyledButton } from '@mantine/core';
import ListInputCell, { CellMark } from './ListInputCell.jsx';
import { ContentValueCard } from './ContentDisplays.jsx';
import { useCatalogContentInfo } from './catalogContentInfo.js';
import { columnStateAttributes, markTexts } from './dateColumns.js';

/**
 * What a cell can ask of the table. The table keeps this object stable for
 * its lifetime, so it never re-renders a cell:
 * - update(itemUid, columnKey, changes): emit an `update-cell` edit
 * - neighbor(columnKey, direction): the next editable column, or null
 * - tabOut(itemUid, columnKey, direction): open that neighbour on the same row
 * - opened(nonce): an open request was carried out; forget it
 */
export const DateCellActions = createContext(null);

/** The pending "open this cell" request: {itemUid, column, nonce} or null. */
export const DateCellOpenRequest = createContext(null);

/**
 * The table's picked-content cache (contentInfoMap), on its own so a cell is
 * not re-rendered by every change to the table's other shared state.
 */
export const DateCellContentInfo = createContext(new Map());

/** One Input cell per date column, for one row. */
export function DateColumnCells({ item, columns, cells }) {
  const request = useContext(DateCellOpenRequest);
  const rowLabel = item.label || 'Row';
  return columns.map((column, columnIndex) => {
    const requested = request?.itemUid === item.uid && request.column === column.key;
    return (
      <div key={column.key} className="col-input" data-column={column.key} {...columnStateAttributes(column)}>
        {!column.skipped && (
          <DateCell
            itemUid={item.uid}
            rowLabel={rowLabel}
            rowAction={item.action}
            rowIndex={item.index}
            column={column}
            cell={cells?.[columnIndex] || EMPTY_CELL}
            openNonce={requested ? request.nonce : null}
          />
        )}
      </div>
    );
  });
}

const EMPTY_CELL = Object.freeze({});

function sameColumn(a, b) {
  return a.key === b.key
    && a.label === b.label
    && !!a.readOnly === !!b.readOnly
    && !!a.current === !!b.current
    && !!a.skipped === !!b.skipped;
}

function sameCell(a, b) {
  return (a.value || '') === (b.value || '')
    && a.action === b.action
    && a.active === b.active
    && !!a.filledByRow === !!b.filledByRow
    && markTexts(a.marks).join('\n') === markTexts(b.marks).join('\n');
}

// A cell re-renders only when what it shows changes: host data is rebuilt on
// every edit, so compare by content, not identity.
function sameCellProps(previous, next) {
  return previous.itemUid === next.itemUid
    && previous.rowLabel === next.rowLabel
    && previous.rowAction === next.rowAction
    && previous.rowIndex === next.rowIndex
    && previous.openNonce === next.openNonce
    && sameColumn(previous.column, next.column)
    && sameCell(previous.cell, next.cell);
}

const DateCell = memo(function DateCell({ itemUid, rowLabel, rowAction, rowIndex, column, cell, openNonce }) {
  const actions = useContext(DateCellActions);
  const contentInfoMap = useContext(DateCellContentInfo);
  const [editing, setEditing] = useState(false);
  const value = cell.value || '';
  const readOnly = !!column.readOnly;
  const contentInfo = useCatalogContentInfo(value, contentInfoMap.get(value));
  const cellName = `${rowLabel} on ${column.label}`;

  const update = useCallback(
    (changes) => actions.update(itemUid, column.key, changes),
    [actions, itemUid, column.key],
  );

  // The table asked this cell to open (Tab from a neighbour): open once, then
  // tell the table so the request cannot open the cell again later.
  useEffect(() => {
    if (openNonce == null) return;
    if (!readOnly) setEditing(true);
    actions.opened(openNonce);
  }, [openNonce, readOnly, actions]);

  useEffect(() => {
    if (readOnly) setEditing(false);
  }, [readOnly]);

  const body = editing && !readOnly ? (
    <ListInputCell
      value={value}
      action={cell.action || rowAction}
      contentInfo={contentInfo}
      onCommit={(input) => update({ input })}
      onUpdate={update}
      logIndex={rowIndex}
      logColumn={column.key}
      filledByRow={!!cell.filledByRow}
      marks={cell.marks}
      emptyLabel="Choose…"
      autoOpen
      onIdle={() => setEditing(false)}
      canTabOut={(direction) => !!actions.neighbor(column.key, direction)}
      onTabOut={(direction) => actions.tabOut(itemUid, column.key, direction)}
    />
  ) : (
    <CellCard
      name={cellName}
      value={value}
      contentInfo={contentInfo}
      filledByRow={!!cell.filledByRow}
      marks={cell.marks}
      onOpen={readOnly ? null : () => setEditing(true)}
    />
  );

  return (
    <div className="input-cell" data-off={cell.active === false ? '' : undefined}>
      <Checkbox
        size="xs"
        checked={cell.active !== false}
        onChange={() => update({ active: cell.active === false })}
        aria-label={cellName}
        disabled={readOnly}
      />
      <div className="input-cell-body">{body}</div>
    </div>
  );
}, sameCellProps);

/** The cell at rest: its value as a card, a button that opens the editor. */
function CellCard({ name, value, contentInfo, filledByRow, marks, onOpen }) {
  const card = (
    <ContentValueCard
      value={value}
      contentInfo={contentInfo}
      muted={filledByRow}
      mark={<CellMark marks={marks} />}
      emptyLabel="Choose…"
    />
  );
  if (!onOpen) return card;
  return (
    <UnstyledButton className="cell-card" aria-label={`Change ${name}`} onClick={onOpen}>
      {card}
    </UnstyledButton>
  );
}
