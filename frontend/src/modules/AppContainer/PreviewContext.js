// PreviewContext.js — true inside an admin preview of an app.
//
// A preview shows what an app looks like; it must never act on the household.
// Hooks that open the microphone or camera, or upload what they captured,
// read this context and refuse while it is true.
import { createContext, useContext } from 'react';

export const PreviewContext = createContext(false);

/** True when the calling component is rendered inside an admin preview. */
export function useIsPreview() {
  return useContext(PreviewContext);
}
