// journeySetup.js — what every journey test shares: the catalog stand-in and
// the module stand-ins that have nothing to do with the journeys.
import { afterEach, beforeEach, vi } from 'vitest';
import { stubCatalog } from './harness.jsx';

export function useJourneySetup() {
  beforeEach(() => {
    stubCatalog();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
}

/** Every command the planner sent, in order, flattened from its batches. */
export function sentCommands(server) {
  return server.requests
    .filter(([kind]) => kind === 'commands')
    .flatMap(([, commands]) => commands);
}
