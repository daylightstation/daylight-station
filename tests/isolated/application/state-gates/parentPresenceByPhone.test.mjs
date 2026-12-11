/**
 * The phone as the second parent-presence method: a biometric approval on a
 * phone the parent enrolled (right after a right code), handed to State Gates
 * by approvals, through a real module and the installed policy.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from '../../../_lib/memory-http/request.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStateGatesModule } from '../../../../__capabilities/state-gates/server/composition.mjs';
import { INSTALLED_STATE_GATES_POLICY } from '../../../../__backend/src/5_composition/modules/installedStateGatesPolicy.mjs';
import { base32Bytes, totpCode } from '../../../../__capabilities/state-gates/server/adapters/parent-code/TotpParentCodeVerifier.mjs';

const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const HOME = 'home';
const T0 = Date.parse('2026-12-10T15:00:10-08:00');
const codeAt = (ms) => totpCode(base32Bytes(RFC_SECRET), Math.floor(ms / 30_000));
const noLog = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), child() { return this; } });
const bio = (over = {}) => ({ userId: 'parent_1', deviceId: 'phone_1', keyId: 'bio-key-1', biometric: true, ...over });

describe('parent presence by phone', () => {
  const dirs = [];
  afterEach(() => {
    vi.useRealTimers();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  async function rig({ phoneWired = true } = {}) {
    vi.useFakeTimers({ now: T0 });
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'parent-phone-'));
    dirs.push(directory);
    const configService = {
      getHouseholdPath: (rel) => path.join(directory, rel),
      reloadHouseholdAppConfig: () => null,
      getHouseholdAppConfig: () => null,
      getHouseholdUsers: () => ['parent_1', 'parent_2', 'child_1'],
      getHouseholdDevices: () => ({ devices: { piano: {} } }),
      getHouseholdTimezone: () => 'America/Los_Angeles',
      getAllHouseholdIds: () => [],
    };
    const principals = Object.fromEntries(Object.keys(INSTALLED_STATE_GATES_POLICY.publishers)
      .filter((id) => !['parent-code', 'parent-phone'].includes(id)).map((id) => [id, Object.freeze({ service: id })]));
    const raised = [];
    let seq = 0;
    const phone = {
      raise: vi.fn(async ({ subjectId, deviceId }) => {
        const requestId = `apr-${String(++seq).padStart(12, '0')}`;
        raised.push({ requestId, subjectId, deviceId });
        return { ok: true, requestId, expiresAt: Date.now() + 120_000 };
      }),
      devicesFor: async (subjectId) => ({ parent_1: ['phone_1'], parent_2: ['phone_2'] }[subjectId] ?? []),
    };
    const gates = await createStateGatesModule({
      householdId: HOME, eventBus: { publish: vi.fn(async () => {}) }, configService,
      clock: { now: () => Date.now() }, logger: noLog(), producerPrincipals: principals,
      installedPolicy: INSTALLED_STATE_GATES_POLICY,
      parentCode: {
        loadSecret: () => RFC_SECRET,
        listUserIds: () => ['parent_1', 'parent_2', 'child_1'],
        getProfile: (id) => (id.startsWith('parent') ? { type: 'owner' } : { type: 'family_member' }),
        ...(phoneWired ? { phone } : {}),
      },
    });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.householdId = HOME; req.isLocal = true; next(); });
    app.use('/state-gates', gates.stateGatesRouter);
    app.use('/entitlements', gates.entitlementsRouter);
    const decision = async (subjectId, deviceId) => {
      const res = await request(app).get('/entitlements').query({
        capabilityId: 'piano.adult-profile', subjectKind: 'learner', subjectId, periodKind: 'interval',
        periodId: `parent-present:${deviceId}`,
      });
      return res.body.items.find((item) => item.period?.id === `parent-present:${deviceId}`) ?? null;
    };
    const handoff = (requestId, over = {}) => gates.parentPresence.phoneApproved(HOME, {
      requestId, subjectId: 'parent_1', deviceId: 'piano', approver: bio(), ...over,
    });
    const poll = (requestId, deviceId = 'piano') => request(app).get(`/state-gates/parent-code/phone/${requestId}`)
      .query({ subjectId: 'parent_1', deviceId });
    const ask = (body) => request(app).post('/state-gates/parent-code/phone').send({ subjectId: 'parent_1', deviceId: 'piano', ...body });
    const enrol = async () => {
      await request(app).post('/state-gates/parent-code').send({ subjectId: 'parent_1', deviceId: 'piano', code: codeAt(Date.now()) });
      const asked = await ask({ enrol: true });
      expect(asked.body).toMatchObject({ ok: true });
      expect(await handoff(asked.body.requestId)).toEqual({ ok: true });
      await request(app).post('/state-gates/parent-code/lock').send({ subjectId: 'parent_1', deviceId: 'piano' });
    };
    return { gates, app, decision, handoff, poll, ask, enrol, raised, phone, directory };
  }

  it('offers set-up, enrols only after a right code, and then the phone alone opens the profile on that kiosk', async () => {
    const { gates, app, decision, handoff, poll, ask, enrol, directory } = await rig();
    expect((await request(app).get('/state-gates/parent-code')).body.phones).toEqual({ parent_1: 'setup', parent_2: 'setup' });
    expect((await ask({})).body).toEqual({ ok: false, reason: 'not-enrolled' });
    expect((await ask({ enrol: true })).status).toBe(403);

    await enrol();
    expect((await request(app).get('/state-gates/parent-code')).body.phones.parent_1).toBe('ready');
    const file = fs.readFileSync(path.join(directory, 'state/state-gates/parent-phones.yml'), 'utf8');
    expect(file).toContain('phone_1');
    expect(file).not.toContain(RFC_SECRET);
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'denied' });

    vi.setSystemTime(T0 + 60_000);
    const asked = await ask({});
    expect(asked.body).toMatchObject({ ok: true, requestId: expect.any(String) });
    expect((await poll(asked.body.requestId)).body).toEqual({ state: 'pending' });
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'denied' });
    expect(await handoff(asked.body.requestId)).toEqual({ ok: true });
    expect((await poll(asked.body.requestId)).body).toEqual({ state: 'open', validUntil: T0 + 60_000 + 300_000 });
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'granted', basisState: 'satisfied' });
    expect(await decision('parent_1', 'other-kiosk')).toBeNull();

    const renewed = await request(app).post('/state-gates/parent-code/renew').send({ subjectId: 'parent_1', deviceId: 'piano' });
    expect(renewed.body).toMatchObject({ ok: true });
    await request(app).post('/state-gates/parent-code/lock').send({ subjectId: 'parent_1', deviceId: 'piano' });
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'denied', basisState: 'unsatisfied' });
    gates.dispose();
  });

  it('opens nothing for another parent, a tap without the biometric key, another phone or key, or a mismatch', async () => {
    const { gates, decision, handoff, ask, enrol } = await rig();
    await enrol();
    const cases = [
      [{ approver: bio({ userId: 'parent_2', deviceId: 'phone_2' }) }, 'not-the-parent'],
      [{ approver: bio({ biometric: false }) }, 'not-the-parent'],
      [{ approver: bio({ deviceId: 'phone_2' }) }, 'not-their-phone'],
      [{ approver: bio({ keyId: 'another-key' }) }, 'not-enrolled'],
      [{ deviceId: 'other-kiosk' }, 'mismatch'],
      [{ subjectId: 'parent_2' }, 'mismatch'],
    ];
    for (const [over, reason] of cases) {
      const asked = await ask({});
      expect(await handoff(asked.body.requestId, over)).toEqual({ ok: false, reason });
      expect(await handoff(asked.body.requestId)).toEqual({ ok: false, reason: 'used' });
    }
    expect(await handoff('apr-unknown00000')).toEqual({ ok: false, reason: 'unknown-request' });
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'denied' });
    gates.dispose();
  });

  it('a request is single use and short lived; enrolment needs a fresh code', async () => {
    const { gates, app, handoff, poll, ask, enrol } = await rig();
    await enrol();
    const asked = await ask({});
    expect(await handoff(asked.body.requestId)).toEqual({ ok: true });
    expect(await handoff(asked.body.requestId)).toEqual({ ok: false, reason: 'used' });

    const late = await ask({});
    vi.setSystemTime(Date.now() + 120_001);
    expect((await poll(late.body.requestId)).body).toEqual({ state: 'expired' });
    expect(await handoff(late.body.requestId)).toEqual({ ok: false, reason: 'expired' });
    expect((await poll(late.body.requestId, 'other-kiosk')).status).toBe(404);

    await request(app).post('/state-gates/parent-code').send({ subjectId: 'parent_1', deviceId: 'piano', code: codeAt(Date.now()) });
    vi.setSystemTime(Date.now() + 2 * 60_000 + 1);
    await request(app).post('/state-gates/parent-code/renew').send({ subjectId: 'parent_1', deviceId: 'piano' });
    expect((await ask({ enrol: true })).status).toBe(403);
    gates.dispose();
  });

  it('a child is refused, and without the phone wired it is a 503 and no phones are offered', async () => {
    const { gates, app } = await rig({ phoneWired: false });
    expect((await request(app).post('/state-gates/parent-code/phone').send({ subjectId: 'child_1', deviceId: 'piano' })).status).toBe(403);
    expect((await request(app).post('/state-gates/parent-code/phone').send({ subjectId: 'parent_1', deviceId: 'piano' })).status).toBe(503);
    expect((await request(app).get('/state-gates/parent-code')).body.phones).toEqual({});
    gates.dispose();
  });
});
