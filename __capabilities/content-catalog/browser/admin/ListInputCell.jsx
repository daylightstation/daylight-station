// ListInputCell.jsx — the Input cell of a list row: the content card when
// showing, the unified ContentCombobox when editing, the app parameter picker
// when the picked app needs a parameter, and the capability warning under it.
// Moved unchanged out of ListsItemRow so a row can render it once (an ordinary
// list) or once per column (a list with date columns).
import React, { useMemo } from 'react';
import ContentCombobox from '../combobox/ContentCombobox.jsx';
import { useAutoResolve } from '../combobox/useAutoResolve.js';
import { isContentIdLike } from '../lib/contentSearchLogic.js';
import { ContentValueCard, contentInfoFromPick } from './ContentDisplays.jsx';
import { AppParamPicker, AppParamResolutionNotice } from './AppParamPicker.jsx';
import { useAppParamOptions } from './useAppParamOptions.js';
import { CapabilityWarning } from './CapabilityWarning.jsx';
import { useListsContext } from './ListsContext.js';
import { useCatalogContentInfo } from './catalogContentInfo.js';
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
 */
export default function ListInputCell({ value, action, contentInfo, onCommit, onUpdate, readOnly = false, logIndex }) {
  const log = useMemo(() => adminLog('ListInputCell'), []);
  const { setContentInfo } = useListsContext();
  const { resolution: pendingApp, select: selectAppParam, retry: retryAppParam, clear: clearAppParam } = useAppParamOptions();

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

  if (readOnly) {
    return <ContentValueCard value={value} contentInfo={contentInfo} />;
  }

  return (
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
            appResults
            selectContainers
            renderValue={({ onStartEdit }) => (
              <ContentValueCard
                value={value}
                contentInfo={contentInfo}
                onStartEdit={() => { cancelAutoResolve(); onStartEdit(); }}
              />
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
