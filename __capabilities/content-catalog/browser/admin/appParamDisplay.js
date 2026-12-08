// appParamDisplay.js — how an app input with a parameter ("app:<id>/<value>")
// is shown: as the option it names (its picture and label), never as the raw
// value. Options come from the same source AppParamPicker uses.
import { useEffect, useState } from 'react';
import { getApp, resolveAppDisplay, resolveParamOptions } from '../../../../frontend/src/lib/appRegistry.js';

// The picker offers "Random" ahead of an app's own options (useAppParamOptions).
const RANDOM_VALUE = 'random';

// One read per parameter spec, shared by every card on the page. A read is
// kept for five minutes, so options added since (a new playlist, a new
// person) appear without a page reload.
const OPTIONS_TTL_MS = 5 * 60 * 1000;
const optionsBySpec = new Map();

export function loadParamOptions(param) {
  const key = JSON.stringify(param);
  const cached = optionsBySpec.get(key);
  if (cached && Date.now() - cached.readAt < OPTIONS_TTL_MS) return cached.pending;
  const pending = Promise.resolve(resolveParamOptions(param)).catch((error) => {
    optionsBySpec.delete(key);
    throw error;
  });
  optionsBySpec.set(key, { pending, readAt: Date.now() });
  return pending;
}

/** The app input's parts when it carries a parameter value, else null. */
function parseParamInput(value) {
  if (typeof value !== 'string' || !value.startsWith('app:')) return null;
  const display = resolveAppDisplay(value);
  if (!display?.paramValue) return null;
  const app = getApp(display.appId);
  return {
    appLabel: display.label,
    appIcon: app?.icon || null,
    param: app?.param || null,
    paramValue: display.paramValue,
  };
}

function optionDisplay(parsed, option) {
  return {
    phase: 'found',
    title: option.label,
    thumbnail: option.thumbnail || parsed.appIcon,
    appLabel: parsed.appLabel,
  };
}

function labelOnlyDisplay(parsed) {
  return { phase: 'label', title: parsed.param?.label || parsed.appLabel, thumbnail: parsed.appIcon };
}

/**
 * The display for an app input with a parameter, or null for any other value.
 * Phases: 'loading' (options on their way), 'found' (an option matched),
 * 'missing' (no option matched), 'label' (the app declares no options, or
 * they could not be read: show its label alone).
 */
export function useAppParamDisplay(value) {
  const parsed = parseParamInput(value);
  const hasOptions = !!parsed?.param?.options;
  const [resolved, setResolved] = useState(null);

  useEffect(() => {
    if (!hasOptions) return undefined;
    let current = true;
    loadParamOptions(parsed.param)
      .then((options) => {
        if (current) setResolved({ value, options: options || [] });
      })
      .catch(() => {
        if (current) setResolved({ value, failed: true });
      });
    return () => { current = false; };
    // The parameter spec is derived from `value`; re-read only when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, hasOptions]);

  if (!parsed) return null;
  if (!hasOptions) return labelOnlyDisplay(parsed);
  if (parsed.paramValue === RANDOM_VALUE) {
    return optionDisplay(parsed, { label: 'Random', thumbnail: null });
  }
  if (resolved?.value !== value) {
    return { phase: 'loading', appLabel: parsed.appLabel, thumbnail: parsed.appIcon };
  }
  if (resolved.failed) return labelOnlyDisplay(parsed);
  const option = resolved.options.find((candidate) => String(candidate.value) === parsed.paramValue);
  if (!option) return { phase: 'missing', appLabel: parsed.appLabel, thumbnail: parsed.appIcon };
  return optionDisplay(parsed, option);
}
