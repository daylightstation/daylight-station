import { test } from 'vitest';
import assert from 'node:assert/strict';
import { fleetFromProvider } from './providerFleet.mjs';

const opener = (value) => async () => ({ getHouseholdAuth: (name) => (name === 'daylight-android' ? value : null) });

test('reads the household daylight-android credential from the resolved data dir', async () => {
  let seen;
  const open = async (args) => { seen = args; return { getHouseholdAuth: () => ({ phone: { token: 't' } }) }; };
  const fleet = await fleetFromProvider({ env: { DAYLIGHT_BASE_PATH: '/base' }, open });
  assert.deepEqual(fleet, { phone: { token: 't' } });
  assert.equal(seen.dataDir, '/base/data');
});

test('says what is missing without a value', async () => {
  await assert.rejects(fleetFromProvider({ env: {}, open: opener({}) }), /DAYLIGHT_BASE_PATH/);
  await assert.rejects(fleetFromProvider({ env: { DAYLIGHT_BASE_PATH: '/b' }, open: opener(null) }), /not set/);
  await assert.rejects(fleetFromProvider({ env: { DAYLIGHT_BASE_PATH: '/b' }, open: async () => { throw Object.assign(new Error('secret-bearing text'), { code: 'malformed' }); } }),
    (e) => /unavailable \(malformed\)/.test(e.message) && !/secret-bearing/.test(e.message));
});
