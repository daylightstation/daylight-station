// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { JamcorderAdapterControl } from './JamcorderAdapterControl.mjs';
import { createMidiAdapterControl } from '../bridge/midiAdapterControl.mjs';

function fake({ rebootStatus = 200, rebootBody = { apiSuccess: true }, upAfterPolls = 1, throwReboot = false } = {}) {
  let t = 0;
  const calls = [];
  let polls = 0;
  const fetchImpl = async (url, opts = {}) => {
    calls.push(`${opts.method ?? 'GET'} ${url}`);
    if (url.endsWith('/api/system/reboot')) {
      if (throwReboot) throw new Error('ECONNREFUSED');
      return { ok: rebootStatus === 200, status: rebootStatus, json: async () => rebootBody };
    }
    polls += 1;
    if (polls < upAfterPolls) throw new Error('down');
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const control = new JamcorderAdapterControl({
    host: '10.0.0.9', fetchImpl, sleep: async (ms) => { t += ms; }, clock: { now: () => t },
    readyBudgetMs: 60_000, downGraceMs: 5_000, pollMs: 3_000,
  });
  return { control, calls };
}

test('jamcorder: reset reboots over the API and waits until it answers', async () => {
  const { control, calls } = fake({ upAfterPolls: 4 });
  const r = await control.reset();
  assert.equal(r.ok, true);
  assert.equal(calls[0], 'POST http://10.0.0.9/api/system/reboot');
  assert.equal(calls.filter((c) => c.includes('/api/bluetooth/state/get')).length, 4);
  assert.equal(r.ms, 5_000 + 3 * 3_000);
});

test('jamcorder: a refused or failed reboot is a result, not a throw', async () => {
  assert.equal((await fake({ rebootStatus: 500 }).control.reset()).ok, false);
  assert.match((await fake({ rebootBody: { apiSuccess: false } }).control.reset()).error, /refused/);
  assert.match((await fake({ throwReboot: true }).control.reset()).error, /ECONNREFUSED/);
});

test('jamcorder: a router that never comes back runs out the budget', async () => {
  const r = await fake({ upAfterPolls: 1_000 }).control.reset();
  assert.equal(r.ok, false);
  assert.match(r.error, /did not answer/);
});

test('factory: the device entry picks the reset; an unknown adapter cannot reset', async () => {
  assert.deepEqual(createMidiAdapterControl({ manufacturer: 'Jamcorder', host: '10.0.0.9' }).describe(), { kind: 'jamcorder', canReset: true });
  const widi = createMidiAdapterControl({ manufacturer: 'CME', type: 'ble-midi' });
  assert.deepEqual(widi.describe(), { kind: 'cme', canReset: false });
  assert.equal((await widi.reset()).ok, false);
  assert.equal(createMidiAdapterControl(null).describe().canReset, false);
  assert.equal(createMidiAdapterControl({ manufacturer: 'Jamcorder' }).describe().canReset, false, 'no host, no reset');
});
