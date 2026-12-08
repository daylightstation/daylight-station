import { createContext, useContext } from 'react';
import { usePeaks } from '../../ContentFilter/reviewPeaks.js';

/**
 * Where the waveform's peaks come from. The value is a HOOK, `(from, to) => PeakSegment[]` with
 * PeakSegment = { start, rate, peaks: Uint8Array }, called by RangeEditor with its window on every
 * render; so a provider must hand over the same function for its whole lifetime (the rules of hooks).
 * The default is the content-filter review page's usePeaks (the film's clip store), so that tool
 * needs no provider; another tool supplies its own source by wrapping the editor in a provider.
 */
export const PeaksContext = createContext(usePeaks);

/** The hook the surrounding provider supplies (or the content-filter one). */
export const usePeaksSource = () => useContext(PeaksContext);

export default PeaksContext;
