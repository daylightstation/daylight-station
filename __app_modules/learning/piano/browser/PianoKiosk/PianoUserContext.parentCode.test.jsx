import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The server's side, as the kiosk sees it. `gate` is what State Gates answers
// for piano.adult-profile after a right code.
let server;
vi.mock('../../../../../frontend/src/lib/api.mjs', () => ({
  DaylightAPI: vi.fn(async (path, body) => server.handle(String(path), body)),
}));
let signedIn = null;
vi.mock('../../../../../frontend/src/lib/auth.js', () => ({ getUser: () => signedIn }));
vi.mock('./kioskDeviceIdentity.js', () => ({ KIOSK_DEVICE_ID: 'piano' }));

import { DaylightAPI } from '../../../../../frontend/src/lib/api.mjs';
import { PianoUserProvider, usePianoUser } from './PianoUserContext.jsx';
import { activitySignal } from './activitySignal.js';

const ROSTER = { users: [
  { id: 'parent_1', name: 'Pat', group_label: 'Dad', schoolLearner: false },
  { id: 'child_1', name: 'Kim', schoolLearner: true },
  { id: 'toddler', name: 'Tod', schoolLearner: true },
] };
const RIGHT = '111111';

function makeServer({ status = { parents: ['parent_1'], configured: true, idleMs: 300_000, lockedOutUntil: null }, gate = true } = {}) {
  const calls = [];
  return {
    calls,
    status,
    gate,
    granted: false,
    async handle(path, body) {
      calls.push({ path, body });
      if (path === 'api/v1/piano/users') return ROSTER;
      if (path === 'api/v1/state-gates/parent-code' && body === undefined) {
        if (this.status instanceof Error) throw this.status;
        return this.status;
      }
      if (path === 'api/v1/state-gates/parent-code') {
        if (this.verifyError) throw this.verifyError;
        if (body.code !== RIGHT) return { ok: false, reason: 'wrong' };
        this.granted = true;
        return { ok: true, validUntil: Date.now() + 300_000 };
      }
      if (path === 'api/v1/state-gates/parent-code/phone') {
        this.phoneAsks = [...(this.phoneAsks ?? []), body];
        if (!body.enrol && this.status.phones?.[body.subjectId] !== 'ready') return { ok: false, reason: 'not-enrolled' };
        return { ok: true, requestId: 'apr-000000000001', expiresAt: Date.now() + 120_000 };
      }
      if (path.startsWith('api/v1/state-gates/parent-code/phone/')) {
        const state = this.phoneAnswer ?? 'pending';
        if (state === 'open') this.granted = true;
        return state === 'open' ? { state, validUntil: Date.now() + 300_000 } : { state };
      }
      if (path === 'api/v1/state-gates/parent-code/renew') return { ok: true, validUntil: Date.now() + 300_000 };
      if (path === 'api/v1/state-gates/parent-code/lock') { this.granted = false; return { ok: true }; }
      if (path.startsWith('api/v1/entitlements?')) {
        const q = new URLSearchParams(path.split('?')[1]);
        if (!this.gate || !this.granted) return { items: [] };
        return { items: [{
          capabilityId: 'piano.adult-profile', subject: { kind: 'learner', id: q.get('subjectId') },
          period: { kind: 'interval', id: q.get('periodId') }, decision: 'granted', degraded: false,
          basisState: 'satisfied', validUntil: Date.now() + 300_000,
        }] };
      }
      throw new Error(`unexpected ${path}`);
    },
  };
}

let ctx;
function Probe() {
  ctx = usePianoUser();
  return <span data-testid="current">{ctx.currentUser ?? ''}</span>;
}
const mount = () => render(<PianoUserProvider pianoId="test"><Probe /></PianoUserProvider>);
const current = () => screen.getByTestId('current').textContent;

async function typeCode(code) {
  for (const digit of code) fireEvent.click(screen.getByRole('button', { name: digit }));
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
}

beforeEach(() => {
  window.history.replaceState({}, '', '/piano');
  localStorage.clear();
  signedIn = null;
  server = makeServer();
  DaylightAPI.mockClear();
  localStorage.setItem('piano:user:test', 'child_1');
});
afterEach(() => vi.useRealTimers());

describe('a parent profile on the open piano kiosk needs the parent code', () => {
  it('a child is picked with no code', async () => {
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    let took;
    act(() => { took = ctx.setCurrentUser('toddler'); });
    expect(took).toBe(true);
    expect(current()).toBe('toddler');
    expect(screen.queryByTestId('parent-code-pad')).toBeNull();
  });

  it('picking a parent opens the pad; the child stays until the right code, then the gate is asked', async () => {
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    let took;
    act(() => { took = ctx.setCurrentUser('parent_1'); });
    expect(took).toBe(false);
    expect(current()).toBe('child_1');
    expect(screen.getByTestId('parent-code-pad')).toBeTruthy();
    expect(screen.getByText('Dad')).toBeTruthy();

    await typeCode('123456');
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/did not work/));
    expect(current()).toBe('child_1');

    await typeCode(RIGHT);
    await waitFor(() => expect(current()).toBe('parent_1'));
    expect(screen.queryByTestId('parent-code-pad')).toBeNull();
    expect(server.calls.some((c) => c.path.startsWith('api/v1/entitlements?') && c.path.includes('capabilityId=piano.adult-profile'))).toBe(true);
    // The parent is never written down for the next reload.
    expect(localStorage.getItem('piano:user:test')).toBe('child_1');
  });

  it('runs the pick\'s follow-up (a card\'s navigation) only after the code', async () => {
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    const then = vi.fn();
    act(() => { ctx.setCurrentUser('parent_1', { then }); });
    expect(then).not.toHaveBeenCalled();
    await typeCode(RIGHT);
    await waitFor(() => expect(then).toHaveBeenCalledTimes(1));
  });

  it('cancel goes back to the child with nothing opened', async () => {
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    fireEvent.click(screen.getByRole('button', { name: /Back to Kim/ }));
    expect(screen.queryByTestId('parent-code-pad')).toBeNull();
    expect(current()).toBe('child_1');
  });

  it('a right code the gate does not grant opens nothing', async () => {
    server.gate = false;
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    await typeCode(RIGHT);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/parent gate is not on/));
    expect(current()).toBe('child_1');
  });

  it('fails closed with a message when the code cannot be checked', async () => {
    server.verifyError = Object.assign(new Error('HTTP 503'), { status: 503 });
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    await typeCode(RIGHT);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Can't check the parent code/));
    expect(current()).toBe('child_1');
  });

  it('a saved parent selection is not restored after a reload, nor handed to a child: nobody is chosen', async () => {
    localStorage.setItem('piano:user:test', 'parent_1');
    mount();
    await waitFor(() => expect(current()).toBe('guest'));
    expect(screen.queryByTestId('parent-code-pad')).toBeNull();
  });

  it("a child's own saved selection still restores", async () => {
    localStorage.setItem('piano:user:test', 'toddler');
    mount();
    await waitFor(() => expect(current()).toBe('toddler'));
  });

  it('an idle lock with no previous player goes to nobody, not to a child', async () => {
    localStorage.clear();
    window.history.replaceState({}, '', '/piano?user=parent_1');
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    mount();
    await waitFor(() => expect(screen.getByTestId('parent-code-pad')).toBeTruthy());
    expect(current()).toBe('guest');
    await typeCode(RIGHT);
    await waitFor(() => expect(current()).toBe('parent_1'));
    await act(async () => { await vi.advanceTimersByTimeAsync(301_000); });
    expect(current()).toBe('guest');
  });

  it('a ?user= naming a parent asks for the code over the fallback', async () => {
    window.history.replaceState({}, '', '/piano?user=parent_1');
    mount();
    await waitFor(() => expect(screen.getByTestId('parent-code-pad')).toBeTruthy());
    expect(current()).toBe('child_1');
  });

  it('when the parent list cannot be read, a profile School does not gate still needs the code', async () => {
    server.status = new Error('down');
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    let took;
    act(() => { took = ctx.setCurrentUser('parent_1'); });
    expect(took).toBe(false);
    act(() => { took = ctx.setCurrentUser('toddler'); });
    expect(took).toBe(true);
  });

  it('locks again after five minutes with no touch, key or note, back to the child', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    await typeCode(RIGHT);
    await waitFor(() => expect(current()).toBe('parent_1'));
    await act(async () => { await vi.advanceTimersByTimeAsync(301_000); });
    expect(current()).toBe('child_1');
    expect(server.calls.some((c) => c.path === 'api/v1/state-gates/parent-code/lock')).toBe(true);
  });

  it('use of the kiosk renews the parent instead', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    await typeCode(RIGHT);
    await waitFor(() => expect(current()).toBe('parent_1'));
    for (let i = 0; i < 8; i += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      activitySignal.bump();
    }
    expect(current()).toBe('parent_1');
    const renewals = server.calls.filter((c) => c.path === 'api/v1/state-gates/parent-code/renew').length;
    expect(renewals).toBeGreaterThan(3);
    expect(renewals).toBeLessThanOrEqual(9); // about once a minute of use, never a storm
  });
});

describe('the phone as the other way in', () => {
  const withPhone = (phones) => makeServer({ status: { parents: ['parent_1'], configured: true, idleMs: 300_000, lockedOutUntil: null, phones } });

  it('a parent with a phone set up approves on it; the kiosk waits, then asks the gate', async () => {
    server = withPhone({ parent_1: 'ready' });
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    fireEvent.click(await screen.findByTestId('parent-code-phone'));
    await waitFor(() => expect(screen.getByTestId('parent-code-phone').textContent).toMatch(/Waiting for your phone/));
    expect(server.phoneAsks).toEqual([{ subjectId: 'parent_1', deviceId: 'piano', enrol: false }]);
    await act(async () => { await new Promise((r) => setTimeout(r, 2_200)); });
    expect(current()).toBe('child_1');

    server.phoneAnswer = 'open';
    await waitFor(() => expect(current()).toBe('parent_1'), { timeout: 4_000 });
    expect(screen.queryByTestId('parent-code-pad')).toBeNull();
    expect(server.calls.some((c) => c.path.startsWith('api/v1/entitlements?'))).toBe(true);
    expect(localStorage.getItem('piano:user:test')).toBe('child_1');
  });

  it('a phone that says no leaves the child, and the code still works', async () => {
    server = withPhone({ parent_1: 'ready' });
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    server.phoneAnswer = 'refused';
    fireEvent.click(await screen.findByTestId('parent-code-phone'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Not approved on the phone/), { timeout: 4_000 });
    expect(current()).toBe('child_1');
    await typeCode(RIGHT);
    await waitFor(() => expect(current()).toBe('parent_1'));
  });

  it('set-up rides on a right code: the phone is asked to enrol only after it', async () => {
    server = withPhone({ parent_1: 'setup' });
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    expect(screen.queryByTestId('parent-code-phone')).toBeNull();
    fireEvent.click(await screen.findByTestId('parent-code-setup-phone'));
    expect(server.phoneAsks).toBeUndefined();
    await typeCode(RIGHT);
    await waitFor(() => expect(current()).toBe('parent_1'));
    await waitFor(() => expect(server.phoneAsks).toEqual([{ subjectId: 'parent_1', deviceId: 'piano', enrol: true }]));
  });

  it('no phone offered when none can be used', async () => {
    server = withPhone({ parent_1: 'none' });
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    act(() => { ctx.setCurrentUser('parent_1'); });
    await screen.findByTestId('parent-code-pad');
    expect(screen.queryByTestId('parent-code-phone')).toBeNull();
    expect(screen.queryByTestId('parent-code-setup-phone')).toBeNull();
  });
});

describe('the explicit Lock for a parent who is done', () => {
  it('one call revokes the grant on the server, drops to nobody, and says so once', async () => {
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    expect(ctx.parentUnlocked).toBe(false);
    act(() => { ctx.setCurrentUser('parent_1'); });
    await typeCode(RIGHT);
    await waitFor(() => expect(current()).toBe('parent_1'));
    expect(ctx.parentUnlocked).toBe(true);
    const seq = ctx.lockSeq;
    let locked;
    act(() => { locked = ctx.lockParent('test'); });
    expect(locked).toBe(true);
    expect(current()).toBe('guest');
    expect(ctx.parentUnlocked).toBe(false);
    expect(ctx.lockSeq).toBe(seq + 1);
    await waitFor(() => expect(server.calls.filter((c) => c.path === 'api/v1/state-gates/parent-code/lock')).toHaveLength(1));
    expect(server.granted).toBe(false);
    // Nobody chosen, not the child who played before.
    expect(localStorage.getItem('piano:user:test')).toBe('guest');
  });

  it('does nothing for a child', async () => {
    mount();
    await waitFor(() => expect(current()).toBe('child_1'));
    let locked;
    act(() => { locked = ctx.lockParent('test'); });
    expect(locked).toBe(false);
    expect(current()).toBe('child_1');
    expect(server.calls.some((c) => c.path === 'api/v1/state-gates/parent-code/lock')).toBe(false);
  });
});
