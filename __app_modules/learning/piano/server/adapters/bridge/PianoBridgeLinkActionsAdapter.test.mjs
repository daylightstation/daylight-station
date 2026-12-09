// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { PianoBridgeLinkActionsAdapter } from './PianoBridgeLinkActionsAdapter.mjs';

function fake(routes) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const path = new URL(url).pathname;
    const key = `${opts.method ?? 'GET'} ${path}`;
    calls.push({ key, body: opts.body ? JSON.parse(opts.body) : undefined, headers: opts.headers });
    const r = routes[key];
    if (!r) return { ok: false, status: 404, json: async () => ({}) };
    const v = typeof r === 'function' ? r(calls.at(-1)) : r;
    if (v instanceof Error) throw v;
    return { ok: (v.status ?? 200) === 200, status: v.status ?? 200, json: async () => v.body ?? {} };
  };
  const slept = [];
  const a = new PianoBridgeLinkActionsAdapter({
    bridgeUrl: 'http://tab:8780', headers: { 'x-daylight-token': 'tok' }, fetchImpl, sleep: async (ms) => { slept.push(ms); },
  });
  return { a, calls, slept };
}

test('link cycle: radio off, settle, radio on, settle, MIDI connect, all with the token', async () => {
  const { a, calls, slept } = fake({
    'POST /bluetooth/power': { body: { ok: true, accepted: true } },
    'POST /connect': { body: { ok: true } },
  });
  assert.deepEqual(await a.linkCycle(4000), { ok: true, error: null });
  assert.deepEqual(calls.map((c) => c.key), ['POST /bluetooth/power', 'POST /bluetooth/power', 'POST /connect']);
  assert.deepEqual(calls.map((c) => c.body?.enabled), [false, true, undefined]);
  assert.equal(calls[0].headers['x-daylight-token'], 'tok');
  assert.deepEqual(slept, [4000, 8000]);
});

test('link cycle: once the radio is off, turning it on is retried', async () => {
  let ons = 0;
  const { a, calls } = fake({
    'POST /bluetooth/power': (c) => (c.body.enabled ? (++ons === 1 ? { status: 500 } : { body: { ok: true } }) : { body: { ok: true } }),
    'POST /connect': { body: { ok: true } },
  });
  assert.equal((await a.linkCycle(0)).ok, true);
  assert.equal(calls.filter((c) => c.body?.enabled === true).length, 2);
});

test('link cycle: a refused radio-off stops before touching anything else', async () => {
  const { a, calls } = fake({ 'POST /bluetooth/power': { body: { ok: false, error: 'Unknown Bluetooth action' } } });
  const r = await a.linkCycle(0);
  assert.equal(r.ok, false);
  assert.match(r.error, /radio off: Unknown Bluetooth action/);
  assert.equal(calls.length, 1);
});

test('probe echo: reads echoed and rtt; a failure is unknown', async () => {
  assert.deepEqual(await fake({ 'POST /loopback': { body: { ok: true, echoed: true, rttMs: 35 } } }).a.probeEcho(),
    { echoed: true, rttMs: 35, error: null });
  assert.equal((await fake({ 'POST /loopback': { body: { ok: true, sent: false, echoed: false } } }).a.probeEcho()).echoed, false);
  assert.equal((await fake({}).a.probeEcho()).echoed, null);
});

test('activity: keys since the last doctor check or a playing take is busy; unreadable is busy', async () => {
  const at = (bytes, playing) => fake({
    'GET /doctor': { body: { ok: true, check: { bytesInSinceLast: bytes } } },
    'GET /status': { body: { seq: { playing } } },
  }).a.activity();
  assert.deepEqual(await at(0, false), { busy: false, known: true, doctorFixing: false });
  assert.deepEqual(await at(120, false), { busy: true, known: true, doctorFixing: false });
  assert.deepEqual(await at(0, true), { busy: true, known: true, doctorFixing: false });
  assert.deepEqual(await fake({}).a.activity(), { busy: true, known: false, doctorFixing: false });
  const fixing = await fake({
    'GET /doctor': { body: { ok: true, fixing: 'L2', check: { bytesInSinceLast: 0 } } },
    'GET /status': { body: {} },
  }).a.activity();
  assert.equal(fixing.doctorFixing, true);
});
