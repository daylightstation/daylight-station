/**
 * Reads a board's HTTP health page: a small JSON status that a firmware board
 * serves and never reports on its own, so it is asked each time it is wanted.
 * The fleet's polled members use it (household `hardware/fleet.yml` `polled:`).
 *
 * Throws on no answer within `timeoutMs` or a non-2xx status; a body that is not
 * JSON reads as `{}` (the board answered, it just said nothing useful).
 */
export function createBoardHealthPageReader({ fetchImpl = globalThis.fetch, timeoutMs = 2500 } = {}) {
  return async function readBoardHealthPage(url) {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json().catch(() => ({}));
  };
}

export default createBoardHealthPageReader;
