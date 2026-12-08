/**
 * TriggerDispatchService with sticker bindings: the tap's context (actor, local
 * clock, target state), `require`, the phone response, and actor in the logs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TriggerDispatchService } from '../../../../__capabilities/device-dispatch/server/application/TriggerDispatchService.mjs';
import { TriggerEvent } from '../../../../__capabilities/device-dispatch/server/domain/TriggerEvent.mjs';
import { parseNfcTags } from '../../../../__capabilities/device-dispatch/server/adapters/parsers/nfcTagsParser.mjs';

const UID = '04a1b2c3d4e5f6';
const STICKER = {
  note: 'Dining table',
  home: 'dining-room',
  action: 'scene',
  scene: 'ambience',
  when: { time: '06:00-23:00' },
  phone_response: { attention: 'heads-up', title: 'TV: ambience', vibration: 'tick', timeoutSec: 4 },
  variants: [
    { when: { users: ['user_3'] }, scene: 'kids-ambience' },
    { when: { target_state: 'playing' }, scene: 'dim', phone_response: { attention: 'passive', title: 'TV: dim' } },
  ],
};

// 2026-12-08T20:00:00Z is 12:00 in Los Angeles; 08:00Z is 00:00 there.
const NOON_LA = Date.parse('2026-12-08T20:00:00Z');
const MIDNIGHT_LA = Date.parse('2026-12-08T08:00:00Z');

function registry(extraTags = {}) {
  return {
    nfc: {
      locations: { phone: { target: 'livingroom-tv', action: 'scene', auth_token: null, notify_unknown: null, defaults: {} } },
      tags: parseNfcTags({ [UID]: STICKER, ...extraTags }, new Set(['phone'])),
    },
  };
}

const tap = (meta = {}, value = UID) => TriggerEvent.create({
  source: 'nfc', location: 'phone', value,
  meta: { actor: { userId: 'user_1', deviceId: 'phone' }, transport: 'phone', tapId: 't-1', lockState: 'unlocked', ...meta },
});

describe('TriggerDispatchService: stickers', () => {
  let actuation;
  let logger;
  let now;
  let states;

  beforeEach(() => {
    actuation = {
      clearDevice: vi.fn(), openDevice: vi.fn(), activateScene: vi.fn().mockResolvedValue({ ok: true }),
      invokeHomeAction: vi.fn(), sendTransport: vi.fn(() => ({ handled: false })), sendNotification: vi.fn(),
      disableAutomation: vi.fn(), enableAutomation: vi.fn(),
    };
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    now = NOON_LA;
    states = {};
  });

  const service = (config = registry()) => new TriggerDispatchService({
    config,
    contentIdResolver: { resolve: () => null },
    actuationGateway: actuation,
    logger,
    clock: () => now,
    createDispatchId: () => 'd-1',
    scheduler: { after: () => () => {} },
    timezone: () => 'America/Los_Angeles',
    targetStateReader: { stateOf: (id) => states[id] ?? null },
  });

  const fired = () => logger.info.mock.calls.filter(([e]) => e === 'trigger.fired').map(([, d]) => d);

  it('fires and answers the label and phone response; the log names the actor and transport', async () => {
    const out = await service().handleEvent(tap());
    expect(out).toMatchObject({ ok: true, label: 'TV: ambience', home: 'dining-room', phoneResponse: { attention: 'heads-up', title: 'TV: ambience', vibration: 'tick', timeoutSec: 4 } });
    expect(actuation.activateScene).toHaveBeenCalledWith('ambience');
    expect(fired().at(-1)).toMatchObject({ ok: true, actor: { userId: 'user_1', deviceId: 'phone' }, transport: 'phone' });
  });

  it('reads the window in the household timezone and refuses outside it', async () => {
    now = MIDNIGHT_LA;
    const out = await service().handleEvent(tap());
    expect(out).toMatchObject({ ok: false, code: 'CONDITION_NOT_MET', label: 'TV: ambience' });
    expect(actuation.activateScene).not.toHaveBeenCalled();
    expect(fired().at(-1)).toMatchObject({ code: 'CONDITION_NOT_MET', actor: { userId: 'user_1' } });
  });

  it('a refused tap leaves no debounce, so the next tap in its window is judged again', async () => {
    const svc = service();
    now = MIDNIGHT_LA;
    await svc.handleEvent(tap());
    now = NOON_LA; // the same key, within 30 s would be debounced if the refusal had kept it
    const out = await svc.handleEvent(tap());
    expect(out.ok).toBe(true);
  });

  it('picks the variant for the actor', async () => {
    await service().handleEvent(tap({ actor: { userId: 'user_3', deviceId: 'phone' } }));
    expect(actuation.activateScene).toHaveBeenCalledWith('kids-ambience');
  });

  it('picks the variant for the target state', async () => {
    states['livingroom-tv'] = 'playing';
    const out = await service().handleEvent(tap());
    expect(actuation.activateScene).toHaveBeenCalledWith('dim');
    expect(out.phoneResponse).toMatchObject({ attention: 'passive', title: 'TV: dim' });
  });

  it('a failing state reader means the state is unknown, not a failed tap', async () => {
    const svc = new TriggerDispatchService({
      config: registry(), contentIdResolver: { resolve: () => null }, actuationGateway: actuation, logger,
      clock: () => now, createDispatchId: () => 'd', scheduler: { after: () => () => {} },
      targetStateReader: { stateOf: () => { throw new Error('cache gone'); } },
    });
    const out = await svc.handleEvent(tap());
    expect(out.ok).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith('trigger.target_state.failed', expect.objectContaining({ target: 'livingroom-tv' }));
  });

  describe('require', () => {
    const cfg = () => registry({
      aa01: { action: 'scene', scene: 'lock-up', require: 'unlock' },
      aa02: { action: 'scene', scene: 'garage', require: 'biometric' },
    });

    it('unlock: a locked phone is refused, an unlocked one fires', async () => {
      const svc = service(cfg());
      expect(await svc.handleEvent(tap({ lockState: 'locked' }, 'aa01'))).toMatchObject({ ok: false, code: 'UNLOCK_REQUIRED', require: 'unlock' });
      expect(actuation.activateScene).not.toHaveBeenCalled();
      expect(await svc.handleEvent(tap({ lockState: 'unlocked' }, 'aa01'))).toMatchObject({ ok: true });
      expect(actuation.activateScene).toHaveBeenCalledWith('lock-up');
    });

    it('unlock: a biometric meets it', async () => {
      expect(await service(cfg()).handleEvent(tap({ lockState: 'locked', biometric: true }, 'aa01'))).toMatchObject({ ok: true });
    });

    it('biometric: an unlocked phone is not enough; a verified biometric is', async () => {
      const svc = service(cfg());
      expect(await svc.handleEvent(tap({}, 'aa02'))).toMatchObject({ ok: false, code: 'CONFIRMATION_REQUIRED', require: 'biometric' });
      expect(await svc.handleEvent(tap({ biometric: true }, 'aa02'))).toMatchObject({ ok: true });
      expect(actuation.activateScene).toHaveBeenCalledWith('garage');
    });

    it('an event with no meta (a fixed reader, the GET route) meets no requirement', async () => {
      const out = await service(cfg()).handleTrigger('phone', 'nfc', 'aa01');
      expect(out).toMatchObject({ ok: false, code: 'UNLOCK_REQUIRED' });
    });
  });

  it('an unknown sticker is TRIGGER_NOT_REGISTERED as before', async () => {
    const out = await service().handleEvent(tap({}, 'ffee'));
    expect(out).toMatchObject({ ok: false, code: 'TRIGGER_NOT_REGISTERED' });
  });
});
