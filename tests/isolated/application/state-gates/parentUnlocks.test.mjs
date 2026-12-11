/**
 * Parent-locked kiosk areas: a parent unlocks `games` (a parent profile) or
 * `curfew` (anyone) for whoever is selected on one kiosk, with the household
 * parent code or a parent's enrolled phone; State Gates decides through
 * entitlements piano.parent-games and piano.curfew-lift.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from '../../../_lib/memory-http/request.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStateGatesModule } from '../../../../__capabilities/state-gates/server/composition.mjs';
import { INSTALLED_STATE_GATES_POLICY } from '../../../../__backend/src/5_composition/modules/installedStateGatesPolicy.mjs';
import { candidateSteps, lockoutAfter, recordAttempt, emptyGateState, isLockedOut } from '../../../../__capabilities/state-gates/server/domain/index.mjs';
import { base32Bytes, totpCode } from '../../../../__capabilities/state-gates/server/adapters/parent-code/TotpParentCodeVerifier.mjs';
import { isParentProfile } from '../../../../__capabilities/state-gates/server/adapters/parent-code/ProfileParentDirectory.mjs';

const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const HOME = 'home';
const T0 = Date.parse('2026-12-10T21:00:10-08:00');
const codeAt = (ms) => totpCode(base32Bytes(RFC_SECRET), Math.floor(ms / 30_000));
const other = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const bio = (over = {}) => ({ userId: 'parent_1', deviceId: 'phone_1', keyId: 'bio-key-1', biometric: true, ...over });

describe('the household parent code: the tablet rules, kept exactly', () => {
  it('matches the RFC 6238 vectors, rejects bad secrets, and keeps the lockout ladder', () => {
    const key = base32Bytes(RFC_SECRET);
    expect(totpCode(key, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(key, Math.floor(1111111109 / 30))).toBe('081804');
    expect(base32Bytes('not base32!')).toBeNull();
    expect(base32Bytes('ABCD')).toBeNull();
    expect([0, 1, 2, 3, 4, 40].map(lockoutAfter)).toEqual([0, 0, 0, 30_000, 60_000, 3_600_000]);
    const now = 30_000 * 100 + 5;
    expect(candidateSteps(now, 100)).toEqual([101]);
    let state = emptyGateState();
    for (let i = 0; i < 3; i += 1) state = recordAttempt(state, { matchedStep: null, nowMs: now }).state;
    expect(isLockedOut(state, now)).toBe(true);
  });

  it('a parent is an owner or has a parent/guardian role', () => {
    expect(isParentProfile({ type: 'owner' })).toBe(true);
    expect(isParentProfile({ type: 'family_member', roles: ['guardian'] })).toBe(true);
    expect(isParentProfile({ type: 'family_member' })).toBe(false);
  });
});

describe('parent-locked areas through a real State Gates module and the installed policy', () => {
  const dirs = [];
  afterEach(() => {
    vi.useRealTimers();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  async function rig({ secret = RFC_SECRET, phoneWired = true } = {}) {
    vi.useFakeTimers({ now: T0 });
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'parent-unlock-'));
    dirs.push(directory);
    const users = ['parent_1', 'parent_2', 'child_1'];
    const configService = {
      getHouseholdPath: (rel) => path.join(directory, rel),
      reloadHouseholdAppConfig: () => null,
      getHouseholdAppConfig: () => null,
      getHouseholdUsers: () => users,
      getHouseholdDevices: () => ({ devices: { piano: {} } }),
      getHouseholdTimezone: () => 'America/Los_Angeles',
      getAllHouseholdIds: () => [],
    };
    const principals = Object.fromEntries(Object.keys(INSTALLED_STATE_GATES_POLICY.publishers)
      .filter((id) => !['parent-code', 'parent-phone'].includes(id)).map((id) => [id, Object.freeze({ service: id })]));
    let seq = 0;
    const phone = {
      raise: vi.fn(async () => ({ ok: true, requestId: `apr-${String(++seq).padStart(12, '0')}`, expiresAt: Date.now() + 120_000 })),
      devicesFor: async (id) => ({ parent_1: ['phone_1'], parent_2: ['phone_2'] }[id] ?? []),
    };
    const logs = [];
    const log = (level) => (event, fields) => logs.push([level, event, fields]);
    const logger = { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error'), child() { return this; } };
    const gates = await createStateGatesModule({
      householdId: HOME, eventBus: { publish: vi.fn(async () => {}) }, configService,
      clock: { now: () => Date.now() }, logger, producerPrincipals: principals,
      installedPolicy: INSTALLED_STATE_GATES_POLICY,
      parentCode: {
        loadSecret: () => secret,
        listUserIds: () => users,
        getProfile: (id) => (id.startsWith('parent') ? { type: 'owner' } : { type: 'family_member' }),
        ...(phoneWired ? { phone } : {}),
      },
    });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.householdId = HOME; req.isLocal = true; next(); });
    app.use('/state-gates', gates.stateGatesRouter);
    app.use('/entitlements', gates.entitlementsRouter);
    const decision = async (capabilityId, subjectId, deviceId = 'piano') => {
      const res = await request(app).get('/entitlements').query({
        capabilityId, subjectKind: 'learner', subjectId, periodKind: 'interval', periodId: `parent-unlock:${deviceId}`,
      });
      return res.body.items.find((item) => item.period?.id === `parent-unlock:${deviceId}`) ?? null;
    };
    const unlock = (body) => request(app).post('/state-gates/parent-unlock').send({ deviceId: 'piano', ...body });
    const lock = (body = {}) => request(app).post('/state-gates/parent-unlock/lock').send({ deviceId: 'piano', ...body });
    const ask = (body) => request(app).post('/state-gates/parent-unlock/phone').send({ deviceId: 'piano', ...body });
    const poll = (requestId, deviceId = 'piano') => request(app).get(`/state-gates/parent-unlock/phone/${requestId}`).query({ deviceId });
    const handoff = (requestId, over = {}) => gates.parentUnlocks.phoneApproved(HOME, {
      requestId, subjectId: 'parent_1', deviceId: 'piano', approver: bio(), ...over,
    });
    return { gates, app, decision, unlock, lock, ask, poll, handoff, logs, phone, directory };
  }

  it('activates the installed graph with both areas', async () => {
    const { gates } = await rig();
    const { definitions } = await gates.administrationOperations.getCurrentEntitlements(HOME);
    expect(definitions.find((d) => d.capabilityId === 'piano.parent-games')).toMatchObject({ gateId: 'parent.games-unlocked', failurePosture: 'fail_closed' });
    expect(definitions.find((d) => d.capabilityId === 'piano.curfew-lift')).toMatchObject({ gateId: 'parent.curfew-lifted', failurePosture: 'fail_closed' });
    expect(definitions.find((d) => d.capabilityId === 'piano.adult-profile')).toBeUndefined();
    gates.dispose();
  });

  it('the code unlocks a parent profile\'s games (and curfew) on that kiosk only, and runs out', async () => {
    const { gates, decision, unlock, logs } = await rig();
    const code = codeAt(T0);
    const opened = await unlock({ subjectId: 'parent_1', areas: ['games', 'curfew'], code });
    expect(opened.body).toEqual({ ok: true, validUntil: T0 + 300_000, areas: ['games', 'curfew'] });
    expect(JSON.stringify(logs)).not.toContain(code);
    expect(JSON.stringify(logs)).not.toContain(RFC_SECRET);
    expect(await decision('piano.parent-games', 'parent_1')).toMatchObject({ decision: 'granted', basisState: 'satisfied' });
    expect(await decision('piano.curfew-lift', 'parent_1')).toMatchObject({ decision: 'granted' });
    expect(await decision('piano.parent-games', 'parent_1', 'other-kiosk')).toBeNull();
    expect(await decision('piano.parent-games', 'parent_2')).toBeNull();
    vi.setSystemTime(T0 + 300_001);
    await gates.administrationOperations.evaluateGates(HOME, 'validity_boundary');
    expect(await decision('piano.parent-games', 'parent_1')).toMatchObject({ decision: 'denied' });
    gates.dispose();
  });

  it('a parent lifts the curfew for a child; games is never a child\'s area; a code works once', async () => {
    const { gates, decision, unlock } = await rig();
    expect((await unlock({ subjectId: 'child_1', areas: ['games'], code: codeAt(T0) })).status).toBe(403);
    const lifted = await unlock({ subjectId: 'child_1', areas: ['curfew'], code: codeAt(T0) });
    expect(lifted.body).toMatchObject({ ok: true, areas: ['curfew'] });
    expect(await decision('piano.curfew-lift', 'child_1')).toMatchObject({ decision: 'granted' });
    expect((await decision('piano.parent-games', 'child_1'))?.decision ?? 'none').not.toBe('granted');
    expect((await unlock({ subjectId: 'parent_1', areas: ['games'], code: codeAt(T0) })).body).toEqual({ ok: false, reason: 'wrong' });
    expect((await unlock({ subjectId: 'stranger', areas: ['curfew'], code: '123456' })).status).toBe(403);
    gates.dispose();
  });

  it('lock re-locks everything on the kiosk at once; a new user\'s unlock locks the last one\'s', async () => {
    const { gates, decision, unlock, lock } = await rig();
    await unlock({ subjectId: 'child_1', areas: ['curfew'], code: codeAt(T0) });
    vi.setSystemTime(T0 + 30_000);
    await unlock({ subjectId: 'parent_1', areas: ['games', 'curfew'], code: codeAt(T0 + 30_000) });
    expect(await decision('piano.curfew-lift', 'child_1')).toMatchObject({ decision: 'denied', basisState: 'unsatisfied' });
    expect((await lock()).body).toEqual({ ok: true });
    expect(await decision('piano.parent-games', 'parent_1')).toMatchObject({ decision: 'denied', basisState: 'unsatisfied' });
    expect(await decision('piano.curfew-lift', 'parent_1')).toMatchObject({ decision: 'denied', basisState: 'unsatisfied' });
    expect(await gates.parentUnlocks.renew(HOME, { deviceId: 'piano' })).toEqual({ ok: false, reason: 'expired' });
    gates.dispose();
  });

  it('wrong codes lock out across kiosks; an unset secret is a 503', async () => {
    const { gates, unlock } = await rig();
    for (let i = 0; i < 3; i += 1) await unlock({ subjectId: 'child_1', areas: ['curfew'], code: other(codeAt(T0)) });
    const locked = await unlock({ deviceId: 'other-kiosk', subjectId: 'child_1', areas: ['curfew'], code: codeAt(T0) });
    expect(locked.body).toMatchObject({ ok: false, reason: 'locked' });
    gates.dispose();
    const unset = await rig({ secret: null });
    expect((await unset.unlock({ subjectId: 'child_1', areas: ['curfew'], code: '123456' })).status).toBe(503);
    unset.gates.dispose();
  });

  it('a parent\'s enrolled phone lifts the curfew for a child; only that parent, biometric, enrolled, once', async () => {
    const { gates, app, decision, unlock, lock, ask, poll, handoff, directory } = await rig();
    expect((await request(app).get('/state-gates/parent-unlock')).body.phones).toEqual({ parent_1: 'setup', parent_2: 'setup' });
    expect((await ask({ approverId: 'parent_1', enrol: true })).status).toBe(403);
    // Enrol: right after a right code on this kiosk (any area), the parent approves on the phone.
    await unlock({ subjectId: 'child_1', areas: ['curfew'], code: codeAt(T0) });
    const enrol = await ask({ approverId: 'parent_1', enrol: true });
    expect(await handoff(enrol.body.requestId)).toEqual({ ok: true });
    expect(fs.readFileSync(path.join(directory, 'state/state-gates/parent-phones.yml'), 'utf8')).toContain('phone_1');
    await lock();
    expect((await request(app).get('/state-gates/parent-unlock')).body.phones.parent_1).toBe('ready');

    expect((await ask({ approverId: 'child_1', subjectId: 'child_1', areas: ['curfew'] })).status).toBe(403);
    expect((await ask({ approverId: 'parent_2', subjectId: 'child_1', areas: ['curfew'] })).body).toEqual({ ok: false, reason: 'not-enrolled' });
    const asked = await ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] });
    expect((await poll(asked.body.requestId)).body).toEqual({ state: 'pending' });
    expect((await poll(asked.body.requestId, 'other-kiosk')).status).toBe(404);
    for (const [over, reason] of [
      [{ approver: bio({ biometric: false }) }, 'not-the-parent'],
    ]) expect(await handoff(asked.body.requestId, over)).toEqual({ ok: false, reason });
    expect(await handoff(asked.body.requestId)).toEqual({ ok: false, reason: 'used' });

    const again = await ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] });
    expect(await handoff(again.body.requestId, { approver: bio({ keyId: 'other-key' }) })).toEqual({ ok: false, reason: 'not-enrolled' });
    const third = await ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] });
    expect(await handoff(third.body.requestId, { deviceId: 'other-kiosk' })).toEqual({ ok: false, reason: 'mismatch' });
    const fourth = await ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] });
    expect(await handoff(fourth.body.requestId)).toEqual({ ok: true });
    expect((await poll(fourth.body.requestId)).body).toMatchObject({ state: 'open' });
    expect(await decision('piano.curfew-lift', 'child_1')).toMatchObject({ decision: 'granted' });
    expect((await decision('piano.parent-games', 'child_1'))?.decision ?? 'none').not.toBe('granted');

    const late = await ask({ approverId: 'parent_1', subjectId: 'parent_1', areas: ['games'] });
    vi.setSystemTime(Date.now() + 120_001);
    expect((await poll(late.body.requestId)).body).toEqual({ state: 'expired' });
    expect(await handoff(late.body.requestId)).toEqual({ ok: false, reason: 'expired' });
    gates.dispose();
  });

  async function enrolled(r) {
    await r.unlock({ subjectId: 'child_1', areas: ['curfew'], code: codeAt(T0) });
    const enrol = await r.ask({ approverId: 'parent_1', enrol: true });
    expect(await r.handoff(enrol.body.requestId)).toEqual({ ok: true });
    await r.lock();
    r.phone.raise.mockClear();
    vi.setSystemTime(T0 + 60_000);
  }
  const statusOf = (r) => request(r.app).get('/state-gates/parent-unlock').query({ deviceId: 'piano' }).then((res) => res.body);

  it('status says how long the lockout lasts, from the server clock, while it lasts', async () => {
    const r = await rig();
    for (let i = 0; i < 3; i += 1) await r.unlock({ subjectId: 'child_1', areas: ['curfew'], code: other(codeAt(T0)) });
    expect(await statusOf(r)).toMatchObject({ lockedOutUntil: T0 + 30_000, lockedOutForMs: 30_000 });
    vi.setSystemTime(T0 + 30_001);
    expect(await statusOf(r)).toMatchObject({ lockedOutUntil: null, lockedOutForMs: 0 });
    r.gates.dispose();
  });

  it('the phone is never blocked by a lockout, and its approval unlocks and clears the lockout', async () => {
    const r = await rig();
    await enrolled(r);
    for (let i = 0; i < 4; i += 1) await r.unlock({ subjectId: 'child_1', areas: ['curfew'], code: '000000' });
    expect((await statusOf(r)).lockedOutForMs).toBeGreaterThan(0);
    const asked = await r.ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] });
    expect(asked.body).toMatchObject({ ok: true });
    expect(await r.handoff(asked.body.requestId)).toEqual({ ok: true });
    expect(await r.decision('piano.curfew-lift', 'child_1')).toMatchObject({ decision: 'granted' });
    expect(await statusOf(r)).toMatchObject({ lockedOutUntil: null, lockedOutForMs: 0 });
    vi.setSystemTime(Date.now() + 30_000);
    expect((await r.unlock({ subjectId: 'child_1', areas: ['curfew'], code: codeAt(Date.now()) })).body).toMatchObject({ ok: true });
    r.gates.dispose();
  });

  it('a wrong code asks each enrolled parent\'s phone once per kiosk; mashing refreshes, never stacks', async () => {
    const r = await rig();
    await enrolled(r);
    for (let i = 0; i < 6; i += 1) await r.unlock({ subjectId: 'child_1', areas: ['curfew'], code: '000000' });
    await vi.waitFor(() => expect(r.phone.raise).toHaveBeenCalledTimes(1));
    expect(r.phone.raise).toHaveBeenCalledWith({ subjectId: 'parent_1', deviceId: 'piano' });
    const { asks } = await statusOf(r);
    expect(asks).toEqual([{ approverId: 'parent_1', expiresAt: expect.any(Number), enrol: false }]);
    // Asking from the pad while one is out refreshes it: same request, the latest user and areas.
    const fromPad = await r.ask({ approverId: 'parent_1', subjectId: 'parent_1', areas: ['games', 'curfew'] });
    expect(r.phone.raise).toHaveBeenCalledTimes(1);
    const requestId = fromPad.body.requestId;
    // The pad is long closed; the parent approves on the phone minutes later.
    vi.setSystemTime(Date.now() + 100_000);
    expect(await r.handoff(requestId)).toEqual({ ok: true });
    expect(await r.decision('piano.parent-games', 'parent_1')).toMatchObject({ decision: 'granted' });
    expect((await statusOf(r)).unlock).toMatchObject({ subjectId: 'parent_1', areas: ['games', 'curfew'] });
    expect((await statusOf(r)).asks).toEqual([]);
    // Once expired, the next attempt asks afresh.
    const next = await r.ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] });
    expect(r.phone.raise).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 120_001);
    expect(await r.handoff(next.body.requestId)).toEqual({ ok: false, reason: 'expired' });
    await r.ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] });
    expect(r.phone.raise).toHaveBeenCalledTimes(3);
    r.gates.dispose();
  });

  it('without the phone wired, asking is a 503 and no phones are offered', async () => {
    const { gates, app, ask } = await rig({ phoneWired: false });
    expect((await ask({ approverId: 'parent_1', subjectId: 'child_1', areas: ['curfew'] })).status).toBe(503);
    expect((await request(app).get('/state-gates/parent-unlock')).body.phones).toEqual({});
    gates.dispose();
  });
});
