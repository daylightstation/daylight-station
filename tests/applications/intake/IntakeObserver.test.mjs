import { describe, it, expect, beforeEach } from 'vitest';
import { IntakeObserver } from "../../../__app_modules/media/media/server/application/intake/runtime/IntakeObserver.mjs";
import { IntakeSessionRegistry } from "../../../__app_modules/media/media/server/application/intake/IntakeSessionRegistry.mjs";
import { FakeAudioIntakeGateway } from "../../../__app_modules/media/media/server/application/intake/test/FakeAudioIntakeGateway.mjs";

/** Manual scheduler: every wait() parks until the test releases it. */
class ManualScheduler {
  waits = [];
  #pending = [];
  wait(ms) {
    this.waits.push(ms);
    return new Promise((resolve) => this.#pending.push(resolve));
  }
  release() {
    const next = this.#pending.shift();
    next?.();
  }
  releaseAll() {
    while (this.#pending.length) this.#pending.shift()();
  }
}

class RecordingLogger {
  entries = [];
  #log(level) { return (event, data) => this.entries.push({ level, event, data }); }
  debug = this.#log('debug');
  info = this.#log('info');
  warn = this.#log('warn');
  error = this.#log('error');
  events(level) { return this.entries.filter((e) => !level || e.level === level).map((e) => e.event); }
}

const settle = () => new Promise((r) => setImmediate(r));

const track = (title) => ({ title, artist: 'Debussy', album: null, durationMs: 300000 });
const source = ({ id = 'pixel', name = 'Pixel', connected = true, title = 'Clair de Lune', status = 'playing', positionMs = 0, sampledAt = 1000 } = {}) => ({
  id, name, connected,
  observation: title === null ? null : { status, positionMs, sampledAt, track: track(title) }
});

describe('IntakeObserver', () => {
  let gateway, registry, published, scheduler, logger, now, observer;

  beforeEach(() => {
    gateway = new FakeAudioIntakeGateway();
    registry = new IntakeSessionRegistry();
    published = [];
    scheduler = new ManualScheduler();
    logger = new RecordingLogger();
    now = 1000;
    observer = new IntakeObserver({
      gateway, registry, scheduler, logger,
      eventPublisher: { publish: (e) => published.push(e) },
      clock: () => now,
    });
  });

  it('requires its dependencies', () => {
    const eventPublisher = { publish() {} };
    expect(() => new IntakeObserver({})).toThrow(/gateway required/);
    expect(() => new IntakeObserver({ gateway })).toThrow(/registry required/);
    expect(() => new IntakeObserver({ gateway, registry })).toThrow(/eventPublisher/);
    expect(() => new IntakeObserver({ gateway, registry, eventPublisher })).toThrow(/scheduler required/);
  });

  it('publishes intake.session.started with the snapshot', async () => {
    gateway.setSources([source()]);
    expect(await observer.tick()).toBe(true);
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      topic: 'intake:session',
      type: 'intake.session.started',
      data: { sourceId: 'pixel', sourceName: 'Pixel', transport: 'playing', positionMs: 0, track: { title: 'Clair de Lune' } }
    });
  });

  it('publishes nothing for an unchanged poll', async () => {
    gateway.setSources([source()]);
    await observer.tick();
    gateway.setSources([source({ positionMs: 1000, sampledAt: 2000 })]);
    now = 2000;
    await observer.tick();
    expect(published.map((e) => e.type)).toEqual(['intake.session.started']);
  });

  it('publishes progressed', async () => {
    gateway.setSources([source()]);
    await observer.tick();
    gateway.setSources([source({ positionMs: 1000, sampledAt: 4000 })]);
    now = 4000;
    await observer.tick();
    expect(published[1]).toMatchObject({ type: 'intake.session.progressed', data: { positionMs: 1000 } });
  });

  it('publishes ended when the title disappears', async () => {
    gateway.setSources([source()]);
    await observer.tick();
    gateway.setSources([{ ...source(), observation: { status: 'stopped', positionMs: 0, sampledAt: 2000, track: { title: '' } } }]);
    await observer.tick();
    expect(published[1]).toEqual({ topic: 'intake:session', type: 'intake.session.ended', data: { sourceId: 'pixel' } });
    expect(registry.get('pixel')).toBeNull();
  });

  it('ends the session when the phone disconnects', async () => {
    gateway.setSources([source()]);
    await observer.tick();
    gateway.setSources([source({ connected: false })]);
    await observer.tick();
    expect(published[1].type).toBe('intake.session.ended');
    expect(registry.get('pixel')).toBeNull();
  });

  it('ends the session when the source is no longer listed', async () => {
    gateway.setSources([source()]);
    await observer.tick();
    gateway.setSources([]);
    await observer.tick();
    expect(published[1]).toEqual({ topic: 'intake:session', type: 'intake.session.ended', data: { sourceId: 'pixel' } });
  });

  it('a malformed observation for one source does not block another', async () => {
    gateway.setSources([
      source({ id: 'pixel', sampledAt: -1 }),
      source({ id: 'ipad', name: 'iPad', title: 'Reverie' }),
    ]);
    expect(await observer.tick()).toBe(true);
    expect(published.map((e) => e.data.sourceId)).toEqual(['ipad']);
    const invalid = logger.entries.find((e) => e.event === 'intake.observe.invalid');
    expect(invalid.data).toMatchObject({ sourceId: 'pixel' });
  });

  it('gateway failure publishes nothing, backs off doubling, and recovers', async () => {
    gateway.setError(new Error('hub down'));
    observer.start();
    await settle();
    for (let i = 0; i < 5; i += 1) {
      scheduler.release();
      await settle();
    }
    expect(published).toHaveLength(0);
    expect(scheduler.waits.slice(0, 5)).toEqual([2000, 4000, 8000, 15000, 15000]);
    expect(logger.events('warn')).toEqual(['intake.observe.failed']);

    gateway.setError(null);
    gateway.setSources([source()]);
    scheduler.release();
    await settle();
    expect(logger.events('info')).toContain('intake.observe.recovered');
    expect(published.map((e) => e.type)).toEqual(['intake.session.started']);
    expect(scheduler.waits.at(-1)).toBe(1000);

    const stopping = observer.stop();
    scheduler.releaseAll();
    await stopping;
  });

  it('a second failure streak warns again', async () => {
    gateway.setError(new Error('down'));
    await observer.tick();
    await observer.tick();
    gateway.setError(null);
    await observer.tick();
    gateway.setError(new Error('down again'));
    expect(await observer.tick()).toBe(false);
    expect(logger.events('warn')).toEqual(['intake.observe.failed', 'intake.observe.failed']);
  });

  it('polls at the interval while healthy and stops cleanly', async () => {
    gateway.setSources([]);
    observer.start();
    observer.start();
    await settle();
    scheduler.release();
    await settle();
    expect(gateway.listCalls).toBe(2);
    expect(scheduler.waits).toEqual([1000, 1000]);
    const stopping = observer.stop();
    scheduler.releaseAll();
    await stopping;
    expect(gateway.listCalls).toBe(2);
  });

  it('refresh() shares a tick already in flight', async () => {
    let release;
    gateway.setSources([source()]);
    gateway.listHook = () => new Promise((r) => { release = r; });
    const a = observer.refresh();
    const b = observer.refresh();
    expect(b).toBe(a);
    release();
    expect(await a).toBe(true);
    expect(gateway.listCalls).toBe(1);
    expect(published).toHaveLength(1);
  });
});
