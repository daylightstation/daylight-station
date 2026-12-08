// ListInputCell.jsx — the Input cell of a list row: the content card when
// showing, the unified ContentCombobox when editing, the app parameter picker
// when the picked app needs a parameter, and the capability warning under it.
// Moved unchanged out of ListsItemRow so a row can render it once (an ordinary
// list) or once per column (a list with date columns).
import React, { useEffect, useMemo, useRef } from 'react';
import { Checkbox, Tooltip } from '@mantine/core';
import ContentCombobox from '../combobox/ContentCombobox.jsx';
import { useAutoResolve } from '../combobox/useAutoResolve.js';
import { isContentIdLike } from '../lib/contentSearchLogic.js';
import { ContentValueCard, contentInfoFromPick } from './ContentDisplays.jsx';
import { AppParamPicker, AppParamResolutionNotice } from './AppParamPicker.jsx';
import { useAppParamOptions } from './useAppParamOptions.js';
import { CapabilityWarning } from './CapabilityWarning.jsx';
import { useListsContext } from './ListsContext.js';
import { useCatalogContentInfo } from './catalogContentInfo.js';
import { markTexts } from './dateColumns.js';
import { getChildLogger } from '../../../../frontend/src/lib/logging/singleton.js';

let _adminLog;
function adminLog(component) {
  if (!_adminLog) _adminLog = getChildLogger({ app: 'admin', sessionLog: true });
  return component ? _adminLog.child({ component }) : _adminLog;
}

/**
 * @param {object} props
 * @param {string} props.value - the committed content id ('' when unset)
 * @param {string} props.action - the row's action label ('Play', 'Open', …)
 * @param {object|null|undefined} props.contentInfo - resolved display info (undefined while loading)
 * @param {(value: string) => void} props.onCommit - a new content id was chosen
 * @param {(patch: object) => void} props.onUpdate - patch from the capability warning's fix
 * @param {boolean} [props.readOnly] - show the card only; clicking does nothing
 * @param {number} [props.logIndex] - the row index, stamped on log events
 *
 * Optional, for date-column cells:
 * @param {boolean} [props.active] - the cell's own checkbox state (default on)
 * @param {() => void} [props.onToggleActive] - given → a checkbox at the cell's left edge
 * @param {string} [props.checkboxLabel] - accessible name of that checkbox
 * @param {boolean} [props.filledByRow] - the row filled this value itself: reduced emphasis
 * @param {{key: string, text: string}[]} [props.marks] - the host's marks, shown as one small mark after the title
 * @param {string} [props.emptyLabel] - text of the empty placeholder
 * @param {(direction: 1|-1) => boolean} [props.canTabOut] - is there a cell to Tab to
 * @param {(direction: 1|-1) => void} [props.onTabOut] - Tab (1) or Shift+Tab (-1) closed the cell
 * @param {number} [props.openRequest] - a new number opens the cell for editing
 */
export default function ListInputCell({
  value,
  action,
  contentInfo,
  onCommit,
  onUpdate,
  readOnly = false,
  logIndex,
  active,
  onToggleActive,
  checkboxLabel,
  filledByRow = false,
  marks,
  emptyLabel,
  canTabOut,
  onTabOut,
  openRequest,
}) {
  // Logged under the row's component name: these events (input.change,
  // app_param.prompt) were the row's before the cell was extracted, and
  // log-store queries match on it.
  const log = useMemo(() => adminLog('ListsItemRow'), []);
  const { setContentInfo } = useListsContext();
  const {
    resolution: pendingApp,
    select: selectAppParam,
    retry: retryAppParam,
    clear: clearAppParam,
  } = useAppParamOptions();

  // Autosave the committed content id (twin parity: ignore empty/unchanged).
  const commitInput = (next) => {
    if (next && next !== value) {
      log.info('input.change', { index: logIndex, oldInput: value, newInput: next });
      onCommit(next);
    }
  };

  // Phase 0 auto-resolve: freeform commits search in the background and
  // replace the value only if it hasn't changed since.
  const { maybeResolve, cancel: cancelAutoResolve } = useAutoResolve({
    value,
    onChange: (id, choice) => {
      if (choice?.title) setContentInfo(id, contentInfoFromPick(id, choice));
      commitInput(id);
    },
  });

  // Receives (id, item?) from ContentCombobox.
  const handleChange = (next, selectedItem) => {
    // App that needs a parameter → show the param picker instead of saving.
    if (selectedItem?.isApp && selectedItem.hasParam) {
      log.info('app_param.prompt', { index: logIndex, appId: selectedItem.appId, paramName: selectedItem.param?.name });
      selectAppParam({ appId: selectedItem.appId, param: selectedItem.param });
      return;
    }
    clearAppParam();
    // Seed the shared content-info cache from the picked item so the display
    // card renders instantly instead of flashing "Resolving...".
    if (next && selectedItem?.title) {
      setContentInfo(next, contentInfoFromPick(next, selectedItem));
    }
    // Freeform (non id-like) commit — kick off background auto-resolve.
    if (next && !selectedItem && !isContentIdLike(next)) {
      maybeResolve(next, 'row-commit');
    }
    commitInput(next);
  };

  // Tab leaves the cell: remember which way at keydown, act once the
  // combobox has committed and closed.
  const tabDirection = useRef(null);
  const handleKeyDownCapture = (event) => {
    if (event.key !== 'Tab' || !onTabOut) return;
    const direction = event.shiftKey ? -1 : 1;
    if (!canTabOut?.(direction)) return;
    event.preventDefault();
    tabDirection.current = direction;
  };
  const handleClose = (reason) => {
    const direction = tabDirection.current;
    tabDirection.current = null;
    if (reason === 'tab' && direction) onTabOut(direction);
  };

  const handledOpenRequest = useRef(null);
  const mark = <CellMark marks={marks} />;
  const card = (onStartEdit) => (
    <ContentValueCard
      value={value}
      contentInfo={contentInfo}
      onStartEdit={onStartEdit}
      muted={filledByRow}
      mark={mark}
      emptyLabel={emptyLabel}
    />
  );

  const body = readOnly ? card() : (
    <>
      {pendingApp?.phase === 'ready' ? (
        <AppParamPicker
          appId={pendingApp.appId}
          param={pendingApp.param}
          options={pendingApp.options}
          onCommit={(fullId) => { clearAppParam(); commitInput(fullId); }}
          onCancel={clearAppParam}
        />
      ) : (
        <>
          <AppParamResolutionNotice resolution={pendingApp} onRetry={retryAppParam} onCancel={clearAppParam} />
          <ContentCombobox
            value={value}
            onChange={handleChange}
            onClose={handleClose}
            appResults
            selectContainers
            renderValue={({ onStartEdit }) => (
              <>
                {card(() => { cancelAutoResolve(); onStartEdit(); })}
                <OpenOnRequest request={openRequest} handled={handledOpenRequest} open={onStartEdit} />
              </>
            )}
          />
        </>
      )}
      {/* Catches an action pointed at a source that can't perform it — the
          failure mode that rendered `action: Display` on a files: image as a
          blank frame with no error on either the screen or this preview. */}
      <CapabilityWarning input={value} action={action} onUpdate={onUpdate} />
    </>
  );

  if (!onToggleActive) {
    return onTabOut ? <div onKeyDownCapture={handleKeyDownCapture}>{body}</div> : body;
  }
  return (
    <div className="input-cell" data-off={active === false ? '' : undefined} onKeyDownCapture={handleKeyDownCapture}>
      <Checkbox
        size="xs"
        checked={active !== false}
        onChange={onToggleActive}
        aria-label={checkboxLabel}
        disabled={readOnly}
      />
      <div className="input-cell-body">{body}</div>
    </div>
  );
}

/** One small mark after a cell's title; its tooltip is the host's own wording. */
function CellMark({ marks }) {
  const texts = markTexts(marks);
  if (texts.length === 0) return null;
  const text = texts.join(' · ');
  return (
    <Tooltip label={text} withArrow position="top">
      <span className="cell-flag" role="img" aria-label={text}>●</span>
    </Tooltip>
  );
}

/**
 * Opens the cell when the host asks with a new request number. The number
 * handled last is kept by the cell, so a cell that closes and shows its card
 * again does not reopen on the same request.
 */
function OpenOnRequest({ request, handled, open }) {
  useEffect(() => {
    if (request == null || handled.current === request) return;
    handled.current = request;
    open();
  }, [request, handled, open]);
  return null;
}

/**
 * An input cell that resolves its own display info: used once per column,
 * where each cell holds a different value from the row's own input.
 */
export function ResolvingInputCell({ value, ...props }) {
  const { contentInfoMap } = useListsContext();
  const contentInfo = useCatalogContentInfo(value, contentInfoMap.get(value));
  return <ListInputCell value={value} contentInfo={contentInfo} {...props} />;
}
