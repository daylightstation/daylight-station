// Home: what pressing Back over and over does until the screen is at its root view,
// in one press.
//
// Each level is ONE real Back press (the caller's `step`, which delivers `escape` the
// way the phone's Back does), so whatever Back does at a level, Home does too: close a
// panel, pop a submenu, dismiss the player overlay. Home adds no rules of its own.
//
// Between levels the unwind waits for the screen to change (React has to commit the
// pop before the next Back lands on the right level). It stops when:
//   root       the probe says the screen is at its root view (nothing is sent there)
//   unhandled  a Back changed nothing (an owner blocked it, or nothing handled it)
//   cycle      a Back led back to a state already seen (e.g. a quit-confirm dialog
//              that opens on Back and closes on the next one)
//   cap        HOME_MAX_LEVELS presses were sent

export const HOME_MAX_LEVELS = 20;

/**
 * @param {object} opts
 * @param {() => {atRoot: boolean, signature: string}} opts.probe  the screen's state now
 * @param {() => void} opts.step                                    one Back press
 * @param {(signature: string) => Promise<boolean>} opts.waitForChange
 *        resolves true once the probe's signature differs from the one given
 * @param {number} [opts.max]
 * @returns {Promise<{levels: number, stopped: 'root'|'unhandled'|'cycle'|'cap'}>}
 */
export async function unwindToRoot({ probe, step, waitForChange, max = HOME_MAX_LEVELS }) {
  const seen = new Set();
  let levels = 0;
  for (;;) {
    const before = probe();
    if (before.atRoot) return { levels, stopped: 'root' };
    if (levels >= max) return { levels, stopped: 'cap' };
    seen.add(before.signature);
    step();
    const changed = await waitForChange(before.signature);
    if (!changed) return { levels, stopped: 'unhandled' };
    levels += 1;
    if (seen.has(probe().signature)) return { levels, stopped: 'cycle' };
  }
}

/**
 * A waitForChange that polls the probe. After the signature changes it waits a short
 * grace period so effects that re-register Back handlers (MenuStack's interceptor, a
 * modal's capture) have run before the next press.
 */
export function pollForChange(probe, { timeoutMs = 400, intervalMs = 16, graceMs = 32 } = {}) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  return async (signature) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      await sleep(intervalMs);
      if (probe().signature !== signature) {
        await sleep(graceMs);
        return true;
      }
      if (Date.now() >= deadline) return false;
    }
  };
}
