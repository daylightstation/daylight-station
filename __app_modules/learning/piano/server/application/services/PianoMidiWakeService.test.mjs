// @vitest-environment node
// __backend/src/3_applications/devices/services/PianoMidiWakeService.test.mjs
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { PianoMidiWakeService } from "./PianoMidiWakeService.mjs";
import { ScreenOverrideService } from "../../../../../../__backend/src/3_applications/devices/services/ScreenOverrideService.mjs";
import { PianoMidiBridgeAdapter } from "../../adapters/bridge/PianoMidiBridgeAdapter.mjs";

class FakeWs { on() {} close() {} }

function makeService(overrides = {}) {
  const screenCalls = [];
  const setScreen = (on) => { screenCalls.push(on); return Promise.resolve({ ok: true }); };
  const deviceService = { get: () => ({ setScreen }) };
  let t = 1_000_000;
  const clock = { now: () => t };
  const advance = (ms) => { t += ms; };
  const fetchCalls = [];
  const fetchImpl = (url, opts = {}) => {
    fetchCalls.push([url, opts]);
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: true }) });
  };
  const screenOverride = new ScreenOverrideService({ clock });
  const bridge = new PianoMidiBridgeAdapter({
    bridgeUrl: 'ws://10.20.30.245:8780/',
    fetchImpl,
    now: () => clock.now(),
    WebSocketImpl: FakeWs,
    logger: { info() {}, warn() {} },
  });
  const svc = new PianoMidiWakeService({
    deviceService,
    deviceId: 'yellow-room-tablet',
    bridge,
    cooldownMs: 8000,
    clock,
    screenOverride,
    logger: { info() {}, warn() {} },
    ...overrides,
  });
  return { svc, screenCalls, advance, fetchCalls, screenOverride };
}

test('suppressWakeUntil skips screen wake pokes while suppressed, resumes after the deadline', async () => {
  const { svc, screenCalls, advance } = makeService();
  svc.suppressWakeUntil(1_000_000 + 30 * 60_000);

  // A note during suppression must NOT wake the screen.
  svc._handleNoteOnForTest();
  await Promise.resolve();
  assert.equal(screenCalls.length, 0);

  // After the deadline, a note wakes normally.
  advance(30 * 60_000 + 1);
  svc._handleNoteOnForTest();
  await Promise.resolve();
  assert.deepEqual(screenCalls, [true]);
});

test('suppressWakeUntil relays the deadline to the device as power.wakeSuppressUntilSec', async () => {
  const { svc, fetchCalls } = makeService();
  const deadline = 1_000_000 + 30 * 60_000;
  svc.suppressWakeUntil(deadline);
  await svc._relayDone();
  assert.equal(fetchCalls.length, 1);
  const [url, opts] = fetchCalls[0];
  assert.equal(url, 'http://10.20.30.245:8780/settings');
  assert.deepEqual(JSON.parse(opts.body), { key: 'power.wakeSuppressUntilSec', value: Math.ceil(deadline / 1000) });
});

test('resumeWake clears the off override and relays a cleared deadline to the device', async () => {
  const { svc, screenCalls, screenOverride, fetchCalls } = makeService();
  svc.suppressWakeUntil(1_000_000 + 30 * 60_000);
  await svc._relayDone();
  svc.resumeWake();
  await svc._relayDone();

  assert.equal(screenOverride.get('yellow-room-tablet'), null);
  assert.deepEqual(JSON.parse(fetchCalls.at(-1)[1].body), { key: 'power.wakeSuppressUntilSec', value: 0 });
  svc._handleNoteOnForTest();
  await Promise.resolve();
  assert.deepEqual(screenCalls, [true]);
});
