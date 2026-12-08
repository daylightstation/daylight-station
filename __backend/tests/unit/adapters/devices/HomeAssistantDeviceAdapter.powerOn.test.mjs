import { describe, it, expect, vi } from 'vitest';
import { HomeAssistantDeviceAdapter } from '#adapters/devices/HomeAssistantDeviceAdapter.mjs';

const quiet = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

/**
 * A fake HA: the on-script "runs" for `scriptRunsMs` (state 'on'), and the
 * sensor reports `sensorAfter` once it finishes ('off' while it runs).
 */
function fakeGateway({ scriptRunsMs, sensorAfter }) {
  let startedAt = null;
  const running = () => startedAt !== null && Date.now() - startedAt < scriptRunsMs;
  const gw = {
    runScript: vi.fn(async () => { startedAt = Date.now(); return { ok: true }; }),
    getState: vi.fn(async (id) => {
      if (id === 'script.tv_on') return { state: running() ? 'on' : 'off' };
      return { state: running() || startedAt === null ? 'off' : sensorAfter };
    }),
    waitForState: vi.fn(async (id, want, { timeoutMs, pollIntervalMs }) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutMs) {
        const s = (await gw.getState(id)).state;
        if (s === want) return { reached: true, elapsedMs: Date.now() - t0, finalState: s };
        await new Promise((r) => setTimeout(r, pollIntervalMs));
      }
      return { reached: false, elapsedMs: Date.now() - t0, finalState: (await gw.getState(id)).state };
    }),
  };
  return gw;
}

const config = (extra = {}) => ({
  displays: { tv: { provider: 'homeassistant', on_script: 'script.tv_on', state_sensor: 'binary_sensor.tv', powerOnRetries: 3 } },
  powerOnWaitOptions: { timeoutMs: 30, pollIntervalMs: 5, scriptRunTimeoutMs: 500, ...extra },
});

describe('HomeAssistantDeviceAdapter powerOn with a slow on-script', () => {
  it('waits for a still-running script instead of re-calling it', async () => {
    const gateway = fakeGateway({ scriptRunsMs: 120, sensorAfter: 'on' });
    const adapter = new HomeAssistantDeviceAdapter(config(), { gateway, logger: quiet });
    const result = await adapter.powerOn('tv');
    expect(result.ok).toBe(true);
    expect(result.verified).toBe(true);
    expect(gateway.runScript).toHaveBeenCalledTimes(1);
  });

  it('retries once the script has finished and the display is still off', async () => {
    const gateway = fakeGateway({ scriptRunsMs: 40, sensorAfter: 'off' });
    const adapter = new HomeAssistantDeviceAdapter(config(), { gateway, logger: quiet });
    const result = await adapter.powerOn('tv');
    expect(result.ok).toBe(false);
    expect(gateway.runScript).toHaveBeenCalledTimes(3);
  });

  it('retries as before when the script finished quickly', async () => {
    const gateway = fakeGateway({ scriptRunsMs: 0, sensorAfter: 'off' });
    const adapter = new HomeAssistantDeviceAdapter(config(), { gateway, logger: quiet });
    await adapter.powerOn('tv');
    expect(gateway.runScript).toHaveBeenCalledTimes(3);
  });
});
