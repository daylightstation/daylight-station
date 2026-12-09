// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHaPlugCycle, resumePlugCycles } from './haPlugCycle.mjs';
import { createPlugCycleJournal } from './plugCycleJournal.mjs';

function gateway(script = {}) {
  const calls = [];
  let onFailures = script.onFailures ?? 0;
  return {
    calls,
    callService: async (domain, service, data) => {
      calls.push(`${domain}.${service}:${data.entity_id}`);
      if (service === 'turn_off' && script.offFails) throw new Error('HA 500');
      if (service === 'turn_on' && onFailures > 0) { onFailures -= 1; throw new Error('HA timeout'); }
    },
  };
}
const sleeps = [];
const sleep = async (ms) => { sleeps.push(ms); };

test('turns off, waits offMs, turns on', async () => {
  sleeps.length = 0;
  const ha = gateway();
  const cycle = createHaPlugCycle({ haGateway: ha, entityId: 'switch.yellow_room_piano_plug', sleep });
  assert.deepEqual(await cycle(10000), { ok: true, error: null, unpowered: false });
  assert.deepEqual(ha.calls, ['switch.turn_off:switch.yellow_room_piano_plug', 'switch.turn_on:switch.yellow_room_piano_plug']);
  assert.deepEqual(sleeps, [10000]);
});

test('turn_off failing leaves power on and reports not-unpowered', async () => {
  const ha = gateway({ offFails: true });
  const r = await createHaPlugCycle({ haGateway: ha, entityId: 'switch.p', sleep })(10000);
  assert.equal(r.ok, false);
  assert.equal(r.unpowered, false);
  assert.match(r.error, /turn_off/);
  assert.deepEqual(ha.calls, ['switch.turn_off:switch.p']);
});

test('turn_on is retried until it lands', async () => {
  const ha = gateway({ onFailures: 2 });
  const r = await createHaPlugCycle({ haGateway: ha, entityId: 'switch.p', sleep })(10000);
  assert.equal(r.ok, true);
  assert.equal(ha.calls.filter((c) => c.startsWith('switch.turn_on')).length, 3);
});

test('turn_on failing every retry reports unpowered', async () => {
  const ha = gateway({ onFailures: 99 });
  const r = await createHaPlugCycle({ haGateway: ha, entityId: 'switch.p', sleep, retries: 3 })(10000);
  assert.equal(r.ok, false);
  assert.equal(r.unpowered, true);
  assert.equal(ha.calls.filter((c) => c.startsWith('switch.turn_on')).length, 4); // first try + 3 retries
});

// The real HomeAssistantAdapter.callService never throws: it resolves {ok:false, error}.
function resolvingGateway({ offFails = false, onFailures = 0 } = {}) {
  const calls = [];
  let left = onFailures;
  return {
    calls,
    callService: async (domain, service, data) => {
      calls.push(`${domain}.${service}:${data.entity_id}`);
      if (service === 'turn_off' && offFails) return { ok: false, error: 'HA 500' };
      if (service === 'turn_on' && left > 0) { left -= 1; return { ok: false, error: 'HA timeout' }; }
      return { ok: true, data: [] };
    },
  };
}

test('a resolved {ok:false} turn_on is retried, and all-failed is unpowered', async () => {
  const ha = resolvingGateway({ onFailures: 99 });
  const r = await createHaPlugCycle({ haGateway: ha, entityId: 'switch.p', sleep, retries: 3 })(10000);
  assert.equal(r.ok, false);
  assert.equal(r.unpowered, true);
  assert.match(r.error, /turn_on: HA timeout/);
  assert.equal(ha.calls.filter((c) => c.startsWith('switch.turn_on')).length, 4);
});

test('a resolved {ok:false} turn_off never touches turn_on and is not unpowered', async () => {
  const ha = resolvingGateway({ offFails: true });
  const r = await createHaPlugCycle({ haGateway: ha, entityId: 'switch.p', sleep })(10000);
  assert.deepEqual(r, { ok: false, unpowered: false, error: 'turn_off: HA 500' });
  assert.deepEqual(ha.calls, ['switch.turn_off:switch.p']);
});

const tmpJournal = () => createPlugCycleJournal({
  file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'plugj-')), 'nested', 'plug-cycle.json'),
  logger: { warn: () => {} },
});

test('journal: a cycle is written before power goes off and cleared once it is back on', async () => {
  const journal = tmpJournal();
  const seen = [];
  const ha = gateway();
  const cycle = createHaPlugCycle({
    haGateway: ha, entityId: 'switch.p', journal,
    sleep: async () => { seen.push(journal.pending().map((p) => p.entityId)); },
  });
  await cycle(10000);
  assert.deepEqual(seen, [['switch.p']], 'pending while the plug is off');
  assert.deepEqual(journal.pending(), []);
});

test('journal: a turn_on that never lands stays pending; a refused turn_off does not', async () => {
  const j1 = tmpJournal();
  await createHaPlugCycle({ haGateway: gateway({ onFailures: 99 }), entityId: 'switch.p', journal: j1, sleep, retries: 1 })(1);
  assert.deepEqual(j1.pending().map((p) => p.entityId), ['switch.p']);
  const j2 = tmpJournal();
  await createHaPlugCycle({ haGateway: gateway({ offFails: true }), entityId: 'switch.p', journal: j2, sleep })(1);
  assert.deepEqual(j2.pending(), []);
});

test('resume: a restart mid-cycle turns the plug back on at boot and clears the entry', async () => {
  const journal = tmpJournal();
  journal.begin('switch.p', 10000, Date.now() - 60_000);
  const ha = gateway();
  const logs = [];
  const r = await resumePlugCycles({ haGateway: ha, journal, sleep, logger: { warn: (e, d) => logs.push([e, d]), error: (e, d) => logs.push([e, d]) } });
  assert.deepEqual(r, [{ entityId: 'switch.p', ok: true, error: null }]);
  assert.deepEqual(ha.calls, ['switch.turn_on:switch.p']);
  assert.deepEqual(journal.pending(), []);
  assert.equal(logs[0][0], 'piano.plug.resumed');
  assert.ok(logs[0][1].offForMs >= 60_000);
});

test('resume: nothing pending, nothing called', async () => {
  const ha = gateway();
  assert.deepEqual(await resumePlugCycles({ haGateway: ha, journal: tmpJournal(), sleep }), []);
  assert.deepEqual(ha.calls, []);
});
