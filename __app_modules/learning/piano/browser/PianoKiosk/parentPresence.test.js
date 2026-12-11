import { describe, it, expect } from 'vitest';
import { grantedPresence, isOpenKioskFor, presenceDeviceId, requiresParentPresence } from './parentPresence.js';

const status = { parents: ['parent_1'] };
const parent = { id: 'parent_1', schoolLearner: false };
const child = { id: 'child_1', schoolLearner: true };

describe('parent presence on the piano kiosk', () => {
  it('a kiosk (it has a ?device= identity) is always open, even with a sign-in token in storage', () => {
    expect(isOpenKioskFor('parent_1', { kioskDeviceId: 'piano', signedInUserId: 'parent_1' })).toBe(true);
  });

  it('a parent\'s own signed-in browser is not the open kiosk for that parent, only for others', () => {
    expect(isOpenKioskFor('parent_1', { kioskDeviceId: null, signedInUserId: 'parent_1' })).toBe(false);
    expect(isOpenKioskFor('parent_2', { kioskDeviceId: null, signedInUserId: 'parent_1' })).toBe(true);
    expect(isOpenKioskFor('parent_1', { kioskDeviceId: null, signedInUserId: null })).toBe(true);
  });

  it('asks for parents on the server list only; children and Guest never', () => {
    const on = { status, kioskDeviceId: 'piano' };
    expect(requiresParentPresence(parent, on)).toBe(true);
    expect(requiresParentPresence(child, on)).toBe(false);
    expect(requiresParentPresence({ id: 'guest' }, on)).toBe(false);
    expect(requiresParentPresence(null, on)).toBe(false);
    expect(requiresParentPresence(parent, { status, kioskDeviceId: null, signedInUserId: 'parent_1' })).toBe(false);
  });

  it('fails closed for anyone School does not gate while the list is unknown', () => {
    expect(requiresParentPresence(parent, { status: null, kioskDeviceId: 'piano' })).toBe(true);
    expect(requiresParentPresence(child, { status: null, kioskDeviceId: 'piano' })).toBe(false);
  });

  it('reads only a live, undegraded grant for this parent on this kiosk', () => {
    const at = 1_000;
    const item = (over) => ({ capabilityId: 'piano.adult-profile', subject: { id: 'parent_1' }, period: { id: 'parent-present:piano' },
      decision: 'granted', degraded: false, basisState: 'satisfied', validUntil: 2_000, ...over });
    const pick = (items) => grantedPresence({ items }, { subjectId: 'parent_1', deviceId: 'piano', at });
    expect(pick([item()])).toBeTruthy();
    expect(pick([item({ degraded: true })])).toBeNull();
    expect(pick([item({ decision: 'denied' })])).toBeNull();
    expect(pick([item({ validUntil: 500 })])).toBeNull();
    expect(pick([item({ period: { id: 'parent-present:other' } })])).toBeNull();
    expect(pick([item({ subject: { id: 'parent_2' } })])).toBeNull();
  });

  it('turns a device id into a period key', () => {
    expect(presenceDeviceId('Yellow Room Tablet')).toBe('yellow-room-tablet');
    expect(presenceDeviceId(null)).toBe('piano-browser');
  });
});
