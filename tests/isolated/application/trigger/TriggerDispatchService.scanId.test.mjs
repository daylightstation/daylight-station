// A scan id makes a held-and-replayed tap safe to send twice. Home Assistant
// holds a tap while the app is unreachable and re-sends it when the app comes
// back; when the first send actually reached the app and only the answer was
// lost (a timeout), the re-send carries the same id and must not act again.
import { describe, test, expect, vi } from 'vitest';
import { TriggerDispatchService } from "../../../../__capabilities/device-dispatch/server/application/TriggerDispatchService.mjs";

const registry = {
  nfc: {
    locations: { livingroom: { target: 'livingroom-tv', action: 'play-next', auth_token: null, defaults: {} } },
    tags: { '838e6806': { global: { plex: '620707' }, overrides: {} } },
  },
};

const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

function makeService({ execute, clock, logger = silent } = {}) {
  const wakeAndLoadService = { execute: execute ?? vi.fn().mockResolvedValue({ ok: true }) };
  const service = new TriggerDispatchService({
    createDispatchId: () => 'dispatch-test-id',
    scheduler: { after: () => () => {} },
    config: registry,
    contentIdResolver: { resolve: (id) => (/^plex:/.test(id) ? { source: 'plex' } : null) },
    wakeAndLoadService,
    logger,
    debounceWindowMs: 3000,
    ...(clock ? { clock } : {}),
  });
  return { service, wakeAndLoadService };
}

describe('TriggerDispatchService — scan id (held-scan replay)', () => {
  test('a re-send of a delivered scan does not dispatch again, even past the debounce window', async () => {
    let now = 1_000_000;
    const { service, wakeAndLoadService } = makeService({ clock: () => now });

    const first = await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 'livingroom:838e6806|1700' });
    expect(first.ok).toBe(true);

    now += 60_000; // well past the 3 s debounce
    const replay = await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 'livingroom:838e6806|1700' });
    expect(replay.ok).toBe(true);
    expect(replay.duplicate).toBe(true);
    expect(wakeAndLoadService.execute).toHaveBeenCalledTimes(1);
  });

  test('a re-send while the first is still in flight waits for it and does not dispatch twice', async () => {
    let release;
    const execute = vi.fn().mockImplementation(() => new Promise((r) => { release = r; }));
    const { service } = makeService({ execute });

    const firstP = service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 's1' });
    await new Promise((r) => setTimeout(r, 0));
    const replayP = service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 's1' });
    release({ ok: true });
    const [first, replay] = await Promise.all([firstP, replayP]);

    expect(first.ok).toBe(true);
    expect(replay.ok).toBe(true);
    expect(replay.duplicate).toBe(true);
    expect(replay.debounced).toBeUndefined();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  test('a scan whose first attempt failed is dispatched on the re-send', async () => {
    const execute = vi.fn()
      .mockRejectedValueOnce(new Error('wake-fail'))
      .mockResolvedValueOnce({ ok: true });
    const { service } = makeService({ execute });

    const first = await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 's2' });
    expect(first.ok).toBe(false);
    const retry = await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 's2' });
    expect(retry.ok).toBe(true);
    expect(retry.duplicate).toBeUndefined();
    expect(execute).toHaveBeenCalledTimes(2);
  });

  test('a new tap (new scan id) of the same tag is a new tap: debounced inside the window, dispatched after', async () => {
    let now = 1_000_000;
    const { service, wakeAndLoadService } = makeService({ clock: () => now });

    await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 'a' });
    const inside = await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 'b' });
    expect(inside.debounced).toBe(true);
    expect(inside.duplicate).toBeUndefined();

    now += 5_000;
    const after = await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 'c' });
    expect(after.ok).toBe(true);
    expect(after.debounced).toBeUndefined();
    expect(wakeAndLoadService.execute).toHaveBeenCalledTimes(2);
  });

  test('scan ids are forgotten after ten minutes', async () => {
    let now = 1_000_000;
    const { service, wakeAndLoadService } = makeService({ clock: () => now });

    await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 'old' });
    now += 10 * 60_000 + 1;
    const late = await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 'old' });
    expect(late.duplicate).toBeUndefined();
    expect(wakeAndLoadService.execute).toHaveBeenCalledTimes(2);
  });

  test('the replay is logged as trigger.duplicate', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    const { service } = makeService({ logger });
    await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 's3' });
    await service.handleTrigger('livingroom', 'nfc', '838e6806', { scanId: 's3' });
    expect(logger.info).toHaveBeenCalledWith('trigger.duplicate', expect.objectContaining({ location: 'livingroom', modality: 'nfc', scanId: 's3' }));
  });

  test('without a scan id nothing changes (no duplicate marking)', async () => {
    let now = 1_000_000;
    const { service, wakeAndLoadService } = makeService({ clock: () => now });
    await service.handleTrigger('livingroom', 'nfc', '838e6806');
    now += 5_000;
    const again = await service.handleTrigger('livingroom', 'nfc', '838e6806');
    expect(again.duplicate).toBeUndefined();
    expect(wakeAndLoadService.execute).toHaveBeenCalledTimes(2);
  });
});
