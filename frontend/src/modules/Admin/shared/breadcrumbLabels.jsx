// breadcrumbLabels.jsx — lets an admin page name its own breadcrumb segments
// (a title in place of an id, a date in place of a plan id, or no crumb at
// all). The header falls back to the URL segment for anything unregistered.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const NO_LABELS = new Map();

const LabelsContext = createContext(NO_LABELS);
const RegisterContext = createContext(null);

/** Holds `path → label` for the pages currently mounted. */
export function BreadcrumbLabelsProvider({ children }) {
  // path → { token, label }; the token lets a page remove only its own entry.
  const [entries, setEntries] = useState(() => new Map());

  const register = useCallback((path, label) => {
    const token = Symbol(path);
    setEntries((previous) => new Map(previous).set(path, { token, label }));
    return () => {
      setEntries((previous) => {
        if (previous.get(path)?.token !== token) return previous;
        const next = new Map(previous);
        next.delete(path);
        return next;
      });
    };
  }, []);

  const labels = useMemo(() => {
    const result = new Map();
    for (const [path, entry] of entries) result.set(path, entry.label);
    return result;
  }, [entries]);

  return (
    <RegisterContext.Provider value={register}>
      <LabelsContext.Provider value={labels}>{children}</LabelsContext.Provider>
    </RegisterContext.Provider>
  );
}

/**
 * Name the breadcrumb for `path` while this component is mounted. A string
 * replaces the derived label; `null` hides that crumb; `undefined` registers
 * nothing (for a label that is still loading).
 */
export function useBreadcrumbLabel(path, label) {
  const register = useContext(RegisterContext);
  useEffect(() => {
    if (!register || !path || label === undefined) return undefined;
    return register(path, label);
  }, [register, path, label]);
}

/** The registered labels, `Map(path → string|null)`. */
export function useBreadcrumbLabels() {
  return useContext(LabelsContext);
}
