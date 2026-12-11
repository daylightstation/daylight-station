import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from '../../../_lib/memory-http/request.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStateGatesModule } from '../../../../__capabilities/state-gates/server/composition.mjs';
import { INSTALLED_STATE_GATES_POLICY } from '../../../../__backend/src/5_composition/modules/installedStateGatesPolicy.mjs';
import {
  candidateSteps, lockoutAfter, parentPresencePeriod, recordAttempt, emptyGateState, isLockedOut,
} from '../../../../__capabilities/state-gates/server/domain/index.mjs';
import { ParentPresenceByCode } from '../../../../__capabilities/state-gates/server/application/usecases/ParentPresenceByCode.mjs';
import {
  TotpParentCodeVerifier, base32Bytes, totpCode,
} from '../../../../__capabilities/state-gates/server/adapters/parent-code/TotpParentCodeVerifier.mjs';
import { isParentProfile, ProfileParentDirectory } from '../../../../__capabilities/state-gates/server/adapters/parent-code/ProfileParentDirectory.mjs';

// RFC 6238 appendix B: the ASCII secret "12345678901234567890", base32.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const HOME = 'home';
const T0 = Date.parse('2026-12-10T15:00:10-08:00');
const noLog = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), child() { return this; } });
const codeAt = (ms) => totpCode(base32Bytes(RFC_SECRET), Math.floor(ms / 30_000));
const other = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('parent code: the tablet rules, kept exactly', () => {
  it('matches the RFC 6238 vectors (six digits)', () => {
    const key = base32Bytes(RFC_SECRET);
    expect(totpCode(key, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(key, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpCode(key, Math.floor(20000000000 / 30))).toBe('353130');
  });

  it('refuses a secret that is not base32 or is too short', () => {
    expect(base32Bytes('not base32!')).toBeNull();
    expect(base32Bytes('ABCD')).toBeNull();
    expect(base32Bytes('')).toBeNull();
    expect(base32Bytes(null)).toBeNull();
    expect(base32Bytes('gezd gnbv gy3t qojq gezd gnbv gy3t qojq')).toEqual(base32Bytes(RFC_SECRET));
  });

  it('three wrong codes are free, then 30 s doubling to an hour', () => {
    expect([0, 1, 2].map(lockoutAfter)).toEqual([0, 0, 0]);
    expect(lockoutAfter(3)).toBe(30_000);
    expect(lockoutAfter(4)).toBe(60_000);
    expect(lockoutAfter(5)).toBe(120_000);
    expect(lockoutAfter(40)).toBe(60 * 60 * 1000);
  });

  it('a step counts once: newer steps only, one either side of now, newest first', () => {
    const now = 30_000 * 100 + 5;
    expect(candidateSteps(now)).toEqual([101, 100, 99]);
    expect(candidateSteps(now, 100)).toEqual([101]);
    const opened = recordAttempt(emptyGateState(), { matchedStep: 100, nowMs: now });
    expect(opened).toMatchObject({ result: 'open', state: { failures: 0, lastUsedStep: 100 } });
    let state = emptyGateState();
    for (let i = 0; i < 3; i += 1) state = recordAttempt(state, { matchedStep: null, nowMs: now }).state;
    expect(isLockedOut(state, now)).toBe(true);
    expect(isLockedOut(state, now + 30_000)).toBe(false);
  });

  it('binds presence to one kiosk and refuses a malformed device id', () => {
    expect(parentPresencePeriod('piano')).toEqual({ kind: 'interval', id: 'parent-present:piano', startsAt: 0, endsAt: null });
    expect(() => parentPresencePeriod('../x')).toThrow();
  });

  it('a parent is the owner or a parent role, never a name or a missing profile', () => {
    expect(isParentProfile({ type: 'owner' })).toBe(true);
    expect(isParentProfile({ type: 'family_member', roles: ['parent'] })).toBe(true);
    expect(isParentProfile({ type: 'family_member', roles: ['sysadmin'] })).toBe(false);
    expect(isParentProfile({ type: 'family_member' })).toBe(false);
    expect(isParentProfile(null)).toBe(false);
  });
});

describe('ParentPresenceByCode', () => {
  function unit({ secret = RFC_SECRET, parents = ['parent_1'] } = {}) {
    let now = T0;
    const observed = [];
    const logger = noLog();
    const presence = new ParentPresenceByCode({
      verifier: new TotpParentCodeVerifier({ loadSecret: () => secret }),
      directory: new ProfileParentDirectory({
        listUserIds: () => ['parent_1', 'child_1'],
        getProfile: (id) => (parents.includes(id) ? { type: 'owner' } : { type: 'family_member' }),
      }),
      observe: async (_hid, assertion) => { observed.push(assertion); },
      now: () => now,
      logger,
    });
    return { presence, observed, logger, tick: (ms) => { now += ms; }, now: () => now };
  }

  it('a right code publishes presence for that parent on that kiosk, valid five minutes', async () => {
    const u = unit();
    const result = await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) });
    expect(result).toEqual({ ok: true, validUntil: T0 + 5 * 60_000 });
    expect(u.observed).toHaveLength(1);
    expect(u.observed[0]).toMatchObject({
      claimTypeId: 'parent-code.verified', value: true, validUntil: T0 + 5 * 60_000,
      subject: { kind: 'learner', id: 'parent_1' }, period: { id: 'parent-present:piano' },
    });
  });

  it('never logs, returns or publishes the code', async () => {
    const u = unit();
    const code = codeAt(T0);
    const result = await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code });
    await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: other(code) });
    const everything = JSON.stringify([result, u.observed, ...Object.values(u.logger).filter((f) => f.mock).map((f) => f.mock.calls)]);
    expect(everything).not.toContain(code);
    expect(everything).not.toContain(RFC_SECRET);
  });

  it('a code is good once', async () => {
    const u = unit();
    const code = codeAt(T0);
    expect((await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code })).ok).toBe(true);
    expect(await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code })).toEqual({ ok: false, reason: 'wrong' });
  });

  it('locks every kiosk after three wrong codes, even a right one, until the lockout passes', async () => {
    const u = unit();
    const wrong = other(codeAt(T0));
    for (let i = 0; i < 2; i += 1) {
      expect(await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: wrong })).toEqual({ ok: false, reason: 'wrong' });
    }
    expect(await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'other-kiosk', code: wrong }))
      .toEqual({ ok: false, reason: 'wrong', lockedOutUntil: T0 + 30_000 });
    expect(await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) }))
      .toEqual({ ok: false, reason: 'locked', lockedOutUntil: T0 + 30_000 });
    u.tick(31_000);
    expect((await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: codeAt(u.now()) })).ok).toBe(true);
    expect(u.observed.every((a) => a.value === true)).toBe(true);
  });

  it('parallel guesses do not share a free try', async () => {
    const u = unit();
    const wrong = other(codeAt(T0));
    const results = await Promise.all(Array.from({ length: 6 }, () => u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: wrong })));
    expect(results.filter((r) => r.reason === 'locked')).toHaveLength(3);
  });

  it('a malformed code is a wrong code, counted', async () => {
    const u = unit();
    expect(await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: '12ab' })).toEqual({ ok: false, reason: 'wrong' });
    expect((await u.presence.status(HOME)).lockedOutUntil).toBeNull();
  });

  it('only a parent may be unlocked', async () => {
    const u = unit();
    await expect(u.presence.verify(HOME, { subjectId: 'child_1', deviceId: 'piano', code: codeAt(T0) }))
      .rejects.toMatchObject({ code: 'NOT_A_PARENT', status: 403 });
    expect(u.observed).toEqual([]);
  });

  it('fails closed when no secret is set up', async () => {
    const u = unit({ secret: null });
    await expect(u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: '123456' }))
      .rejects.toMatchObject({ code: 'PARENT_CODE_UNAVAILABLE', status: 503 });
    expect(await u.presence.status(HOME)).toMatchObject({ configured: false, parents: ['parent_1'] });
  });

  it('renews only an open grant, sliding five minutes, never past an hour from the code', async () => {
    const u = unit();
    expect(await u.presence.renew(HOME, { subjectId: 'parent_1', deviceId: 'piano' })).toEqual({ ok: false, reason: 'expired' });
    await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) });
    expect(await u.presence.renew(HOME, { subjectId: 'parent_1', deviceId: 'other-kiosk' })).toEqual({ ok: false, reason: 'expired' });
    for (let i = 0; i < 14; i += 1) {
      u.tick(4 * 60_000);
      const renewed = await u.presence.renew(HOME, { subjectId: 'parent_1', deviceId: 'piano' });
      expect(renewed.ok).toBe(true);
      expect(renewed.validUntil).toBe(Math.min(u.now() + 5 * 60_000, T0 + 60 * 60_000));
    }
    u.tick(5 * 60_000);
    expect(await u.presence.renew(HOME, { subjectId: 'parent_1', deviceId: 'piano' })).toEqual({ ok: false, reason: 'expired' });
  });

  it('a grant left idle past five minutes cannot be renewed', async () => {
    const u = unit();
    await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) });
    u.tick(5 * 60_000);
    expect(await u.presence.renew(HOME, { subjectId: 'parent_1', deviceId: 'piano' })).toEqual({ ok: false, reason: 'expired' });
  });

  it('lock publishes false and ends the grant', async () => {
    const u = unit();
    await u.presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) });
    expect(await u.presence.lock(HOME, { subjectId: 'parent_1', deviceId: 'piano' })).toEqual({ ok: true });
    expect(u.observed.at(-1)).toMatchObject({ value: false });
    expect(u.observed.at(-1).validUntil).toBeUndefined();
    expect(u.observed.at(-1).sourceRevision).toBeGreaterThan(u.observed[0].sourceRevision);
    expect(await u.presence.renew(HOME, { subjectId: 'parent_1', deviceId: 'piano' })).toEqual({ ok: false, reason: 'expired' });
  });
});

describe('parent presence through a real State Gates module and the installed policy', () => {
  const dirs = [];
  afterEach(() => {
    vi.useRealTimers();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  async function rig({ secret = RFC_SECRET } = {}) {
    vi.useFakeTimers({ now: T0 });
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'parent-presence-'));
    dirs.push(directory);
    const configService = {
      getHouseholdPath: () => path.join(directory, 'state-gates/current'),
      reloadHouseholdAppConfig: () => null,
      getHouseholdAppConfig: () => null,
      getHouseholdUsers: () => ['parent_1', 'child_1'],
      getHouseholdDevices: () => ({ devices: { piano: {} } }),
      getHouseholdTimezone: () => 'America/Los_Angeles',
      getAllHouseholdIds: () => [],
    };
    const principals = Object.fromEntries(Object.keys(INSTALLED_STATE_GATES_POLICY.publishers)
      .filter((id) => id !== 'parent-code').map((id) => [id, Object.freeze({ service: id })]));
    const gates = await createStateGatesModule({
      householdId: HOME, eventBus: { publish: vi.fn(async () => {}) }, configService,
      clock: { now: () => Date.now() }, logger: noLog(), producerPrincipals: principals,
      installedPolicy: INSTALLED_STATE_GATES_POLICY,
      parentCode: {
        loadSecret: () => secret,
        listUserIds: () => ['parent_1', 'child_1'],
        getProfile: (id) => (id === 'parent_1' ? { type: 'owner' } : { type: 'family_member' }),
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
    return { gates, app, decision };
  }

  it('activates the installed graph with the parent gate', async () => {
    const { gates } = await rig();
    const { definitions } = await gates.administrationOperations.getCurrentEntitlements(HOME);
    expect(definitions.find((d) => d.capabilityId === 'piano.adult-profile')).toMatchObject({ gateId: 'parent.present', failurePosture: 'fail_closed' });
    gates.dispose();
  });

  it('a right code grants the parent profile on that kiosk only, and it runs out', async () => {
    const { gates, app, decision } = await rig();
    expect(await decision('parent_1', 'piano')).toBeNull();
    const status = await request(app).get('/state-gates/parent-code');
    expect(status.body).toMatchObject({ parents: ['parent_1'], configured: true, idleMs: 300_000, lockedOutUntil: null });
    const opened = await request(app).post('/state-gates/parent-code').send({ subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) });
    expect(opened.status).toBe(200);
    expect(opened.body).toEqual({ ok: true, validUntil: T0 + 300_000 });
    expect(JSON.stringify(opened.body)).not.toContain(codeAt(T0));
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'granted', degraded: false, basisState: 'satisfied' });
    expect(await decision('parent_1', 'other-kiosk')).toBeNull();

    vi.setSystemTime(T0 + 300_001);
    await gates.administrationOperations.evaluateGates(HOME, 'validity_boundary');
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'denied', degraded: true });
    gates.dispose();
  });

  it('lock denies at once; a wrong code grants nothing', async () => {
    const { gates, app, decision } = await rig();
    const wrong = await request(app).post('/state-gates/parent-code').send({ subjectId: 'parent_1', deviceId: 'piano', code: other(codeAt(T0)) });
    expect(wrong.body).toEqual({ ok: false, reason: 'wrong' });
    expect(await decision('parent_1', 'piano')).toBeNull();
    await request(app).post('/state-gates/parent-code').send({ subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) });
    const locked = await request(app).post('/state-gates/parent-code/lock').send({ subjectId: 'parent_1', deviceId: 'piano' });
    expect(locked.body).toEqual({ ok: true });
    expect(await decision('parent_1', 'piano')).toMatchObject({ decision: 'denied', degraded: false, basisState: 'unsatisfied' });
    gates.dispose();
  });

  it('a child cannot be put behind (or through) the parent gate; an unset secret is a 503', async () => {
    const { gates, app } = await rig({ secret: null });
    const child = await request(app).post('/state-gates/parent-code').send({ subjectId: 'child_1', deviceId: 'piano', code: '123456' });
    expect(child.status).toBe(403);
    const parent = await request(app).post('/state-gates/parent-code').send({ subjectId: 'parent_1', deviceId: 'piano', code: '123456' });
    expect(parent.status).toBe(503);
    expect(parent.body.code ?? parent.body.error).toBeTruthy();
    gates.dispose();
  });
});

describe('parent code with a household policy that lacks the parent gate', () => {
  it('fails closed with a 503 instead of opening anything', async () => {
    const presence = new ParentPresenceByCode({
      verifier: new TotpParentCodeVerifier({ loadSecret: () => RFC_SECRET }),
      directory: new ProfileParentDirectory({ listUserIds: () => ['parent_1'], getProfile: () => ({ type: 'owner' }) }),
      observe: async () => { throw Object.assign(new Error('Unknown claim type'), { code: 'CLAIM_TYPE_UNKNOWN' }); },
      now: () => T0,
    });
    await expect(presence.verify(HOME, { subjectId: 'parent_1', deviceId: 'piano', code: codeAt(T0) }))
      .rejects.toMatchObject({ code: 'PARENT_CODE_UNAVAILABLE', status: 503 });
    expect(await presence.renew(HOME, { subjectId: 'parent_1', deviceId: 'piano' })).toEqual({ ok: false, reason: 'expired' });
  });
});
