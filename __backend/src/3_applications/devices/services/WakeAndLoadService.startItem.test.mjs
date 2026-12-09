// `/device/:id/load?queue=<show>&start=<episode>` (2026-12-09, a restarted
// Bluey episode lost its show): the screen's queue begins at that episode.
// A screen reads the item as `startItem` (on a page URL `start` is a start
// time in seconds), on the warm command and on the cold URL alike, and the
// prewarm prepares the episode the screen plays first.
import { contentRequiresCamera } from '../../../5_composition/policies/contentRequiresCamera.mjs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WakeAndLoadService, withScreenStartItem } from './WakeAndLoadService.mjs';
import { EventBusDeviceTransportGateway } from '#adapters/devices/EventBusDeviceTransportGateway.mjs';
import { AUTOPLAY_ACTIONS, autoplayToAction, parseAutoplayParams } from '../../../../../frontend/src/lib/parseAutoplayParams.js';
import { testApplicationRuntime } from '../../../../../tests/_lib/applicationRuntime.mjs';

const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

describe('withScreenStartItem', () => {
  it('a content-id start becomes startItem', () => {
    expect(withScreenStartItem({ queue: 'plex:59493', start: 'plex:266151' })).toEqual({ queue: 'plex:59493', startItem: 'plex:266151' });
  });
  it('a numeric start stays a start time', () => {
    expect(withScreenStartItem({ play: 'plex:1', start: '0' })).toEqual({ play: 'plex:1', start: '0' });
  });
  it('an older hand-off startItem is kept; start wins when both are given', () => {
    expect(withScreenStartItem({ queue: 'talk:x', startItem: 'talk:x/25' })).toEqual({ queue: 'talk:x', startItem: 'talk:x/25' });
    expect(withScreenStartItem({ queue: 'plex:9', startItem: 'plex:1', start: 'plex:2' }).startItem).toBe('plex:2');
  });
});

describe('WakeAndLoadService: a queue begun at an item', () => {
  let svc; let device; let broadcast; let eventBus; let prewarmService;
  beforeEach(() => {
    broadcast = vi.fn();
    eventBus = {
      getTopicSubscriberCount: vi.fn().mockReturnValue(1),
      waitForMessage: vi.fn().mockResolvedValue({ topic: 'device-ack', deviceId: 'tv', commandId: 'd', ok: true }),
      subscribe: vi.fn().mockReturnValue(() => {}),
    };
    device = {
      id: 'tv', screenPath: '/screen/tv', defaultVolume: 10,
      hasCapability: vi.fn().mockReturnValue(false),
      powerOn: vi.fn().mockResolvedValue({ ok: true, verified: true, elapsedMs: 50 }),
      setVolume: vi.fn().mockResolvedValue({ ok: true }),
      prepareForContent: vi.fn().mockResolvedValue({ ok: true, coldRestart: false, cameraAvailable: true }),
      loadContent: vi.fn().mockResolvedValue({ ok: true }),
    };
    prewarmService = { prewarm: vi.fn().mockResolvedValue({ status: 'ok', token: 't1', contentId: 'plex:266151', queueContentIds: ['plex:266151'] }) };
    svc = new WakeAndLoadService({ contentRequiresCamera,
      ...testApplicationRuntime(),
      deviceService: { get: vi.fn().mockReturnValue(device) },
      readinessPolicy: { isReady: vi.fn().mockResolvedValue({ ready: true }) },
      screenGateway: new EventBusDeviceTransportGateway({ eventBus, broadcastEvent: broadcast }),
      prewarmService,
      logger: logger(),
    });
  });
  const queueParams = () => broadcast.mock.calls.map(([m]) => m).filter((m) => m?.command === 'queue').at(-1)?.params;

  it('warm: the play-now carries startItem, and the prewarm is asked for the same start', async () => {
    await svc.execute('tv', { queue: 'plex:59493', start: 'plex:266151', shuffle: '1' }, { dispatchId: 'd' });
    expect(prewarmService.prewarm).toHaveBeenCalledWith('plex:59493', expect.objectContaining({ start: 'plex:266151', shuffle: true }));
    expect(queueParams()).toMatchObject({ op: 'play-now', contentId: 'plex:59493', startItem: 'plex:266151', shuffle: '1', prewarmContentId: 'plex:266151' });
    expect(queueParams()).not.toHaveProperty('start');
  });

  it('cold: the page URL carries startItem onto the queue the screen mounts', async () => {
    eventBus.getTopicSubscriberCount.mockReturnValue(0);
    await svc.execute('tv', { queue: 'plex:59493', start: 'plex:266151' }, { dispatchId: 'cold' });
    const coldQuery = device.loadContent.mock.calls.at(-1)[1];
    expect(coldQuery).not.toHaveProperty('start');
    expect(autoplayToAction(parseAutoplayParams(`?${new URLSearchParams(coldQuery)}`, AUTOPLAY_ACTIONS)).payload)
      .toMatchObject({ contentId: 'plex:59493', startItem: 'plex:266151' });
  });
});
