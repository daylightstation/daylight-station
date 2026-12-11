import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getUser } from '../../../../../frontend/src/lib/auth.js';
import getLogger from '../../../../../frontend/src/lib/logging/Logger.js';
import { resolveProfile, GUEST_PROFILE } from './pianoUser.js';
import { KIOSK_DEVICE_ID } from './kioskDeviceIdentity.js';
import { activitySignal } from './activitySignal.js';
import { usePianoUser } from './PianoUserContext.jsx';
import ParentCodePad from './ParentCodePad.jsx';
import {
  DEFAULT_IDLE_MS, PHONE_POLL_MS, RENEW_EVERY_MS, areasFor, askUnlockPhone, fetchUnlockStatus, gamesLockedFor,
  lockUnlocks, pollUnlockPhone, readAreaDecision, renewUnlock, submitUnlockCode, unlockDeviceId,
} from './parentUnlock.js';

/**
 * Parent-locked areas of the shared piano kiosk: a parent profile's Games, and
 * the curfew (for whoever is selected). Choosing a profile is free; these areas
 * ask for the household parent code or a parent's phone, and State Gates
 * decides (`piano.parent-games`, `piano.curfew-lift`).
 *
 * One unlock at a time, for the selected user, held in memory only (a reload
 * locks). It belongs to that user: choosing someone else locks it. Use of the
 * kiosk renews it; five minutes without a touch, key or note locks it, and so
 * does "Lock" — everything at once, on the server too. Idle re-locks in place
 * (a game asks again, the menu greys); "Lock" bumps `lockSeq`, which the shell
 * answers by leaving for home.
 */
const ParentUnlockContext = createContext(null);

const AREA_TITLE = Object.freeze({ games: 'Unlock Games', curfew: 'Lift the curfew' });

function phoneMessage(reason) {
  return ({
    'not-enrolled': 'That phone is not set up yet. Enter the code.',
    'already-open': 'That phone was asked already. Check it.',
    limit: 'Too many phone asks today. Enter the code.',
    refused: 'Not approved on the phone. Try again.',
    expired: 'No answer from the phone. Try again.',
  })[reason] ?? "Can't reach the phone. Enter the code.";
}

const signedInUserId = () => {
  try { return getUser()?.sub ?? null; } catch { return null; }
};
const nameOf = (profile) => profile?.group_label || profile?.name || null;

export const STATUS_TIMEOUT_MS = 4000;

export function ParentUnlockProvider({ children }) {
  const { users, currentUser } = usePianoUser();
  const logger = useMemo(() => getLogger().child({ component: 'piano-parent-unlock' }), []);
  const deviceId = useMemo(() => unlockDeviceId(KIOSK_DEVICE_ID), []);
  // undefined while loading; null when it could not be read (asked again every 30 s).
  const [status, setStatus] = useState(undefined);
  const [unlock, setUnlock] = useState(null);
  const [pad, setPad] = useState(null);
  const [padState, setPadState] = useState({ busy: false, message: null, tone: 'info', lockedUntil: null });
  const [phoneWait, setPhoneWait] = useState(null);
  const [setupOn, setSetupOn] = useState(false);
  const [lockSeq, setLockSeq] = useState(0);
  const lastRenewRef = useRef(0);

  // A stalled or malformed answer is a failed read: Games waits on this for everyone,
  // children included, so it must never wait for ever.
  const loadStatus = useCallback(() => {
    let timer = null;
    const slow = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('status timed out')), STATUS_TIMEOUT_MS); });
    return Promise.race([fetchUnlockStatus(), slow])
      .then((s) => { if (!s || !Array.isArray(s.parents)) throw new Error('status unreadable'); setStatus(s); return s; })
      .finally(() => clearTimeout(timer));
  }, []);
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const load = () => {
      loadStatus().catch((error) => {
        if (cancelled) return;
        logger.warn('piano.parent-unlock.status-failed', { error: error?.message ?? String(error) });
        setStatus(null);
        timer = setTimeout(load, 30_000);
      });
    };
    load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [loadStatus, logger]);

  const parents = Array.isArray(status?.parents) ? status.parents : null;
  const live = unlock && unlock.validUntil > Date.now() ? unlock : null;

  /** Whether this area is open for this user (default: the selected one) right now. */
  const isUnlocked = useCallback((area, subjectId = currentUser) => Boolean(
    live && live.subjectId === subjectId && live.areas.includes(area),
  ), [live, currentUser]);

  /** Whether Games ask for a parent on this profile (a parent's profile, on the open kiosk). */
  const gamesLocked = useCallback((userId = currentUser) => gamesLockedFor(
    users.find((u) => u.id === userId) ?? (userId ? { id: userId } : null),
    { parents, kioskDeviceId: KIOSK_DEVICE_ID, signedInUserId: signedInUserId() },
  ), [users, currentUser, parents]);

  /** Locks everything on this kiosk, on the server too. `announce` bumps lockSeq (the shell leaves for home). */
  const lockAll = useCallback((reason = 'kiosk', { announce = true } = {}) => {
    setPhoneWait(null);
    setUnlock((current) => {
      if (current) {
        lockUnlocks({ deviceId, subjectId: current.subjectId, areas: current.areas, reason })
          .catch(() => { /* the window runs out on its own */ });
      }
      return null;
    });
    if (announce) setLockSeq((n) => n + 1);
    logger.info('piano.parent-unlock.locked', { reason });
  }, [deviceId, logger]);

  // An unlock belongs to whoever it was opened for: choosing someone else locks it.
  useEffect(() => {
    if (unlock && unlock.subjectId !== currentUser) lockAll('switched', { announce: false });
  }, [currentUser, unlock, lockAll]);

  /** Opens the pad for an area, for the selected user. `then` runs once it is open; `onCancel` on cancel. */
  const requestUnlock = useCallback((area, { then = null, onCancel = null } = {}) => {
    // Nobody (guest) is not a household member: there is no one to unlock for.
    if (!currentUser || currentUser === GUEST_PROFILE.id) return false;
    logger.info('piano.parent-unlock.asked', { area, subjectId: currentUser });
    setPadState({ busy: false, message: null, tone: 'info', lockedUntil: status?.lockedOutUntil ?? null });
    setPhoneWait(null);
    setSetupOn(false);
    setPad({ area, subjectId: currentUser, then, onCancel });
    loadStatus().catch(() => { /* the loaded status stands */ });
    return true;
  }, [currentUser, status, loadStatus, logger]);

  const opened = useCallback((subjectId, areas, validUntil, method) => {
    lastRenewRef.current = Date.now();
    setUnlock({ subjectId, areas, validUntil, openedAt: lastRenewRef.current });
    const then = pad?.then;
    setPad(null);
    setPhoneWait(null);
    setPadState({ busy: false, message: null, tone: 'info', lockedUntil: null });
    logger.info('piano.parent-unlock.opened', { subjectId, areas, method });
    then?.();
  }, [pad, logger]);

  /** The gate decides: the asked area must read granted before anything opens. */
  const confirm = useCallback(async (subjectId, areas, fallbackUntil) => {
    const decision = await readAreaDecision({ area: pad.area, subjectId, deviceId });
    return decision ? (decision.validUntil ?? fallbackUntil) : null;
  }, [pad, deviceId]);

  const submitCode = useCallback(async (code) => {
    if (!pad) return null;
    const { subjectId, area } = pad;
    const areas = [...new Set([area, ...areasFor(subjectId, parents ?? [])])];
    setPadState((s) => ({ ...s, busy: true, message: null }));
    try {
      const result = await submitUnlockCode({ subjectId, deviceId, areas, code });
      if (!result?.ok) {
        setPadState({ busy: false, tone: 'error', lockedUntil: result?.lockedOutUntil ?? null, message: result?.reason === 'locked' ? null : 'That code did not work. Try again.' });
        logger.info('piano.parent-unlock.refused', { area, reason: result?.reason ?? 'unknown' });
        return 'wrong';
      }
      const validUntil = await confirm(subjectId, result.areas ?? areas, result.validUntil);
      if (!validUntil) {
        setPadState({ busy: false, tone: 'error', lockedUntil: null, message: 'The code was right, but this lock is not on. Tell the household admin.' });
        logger.warn('piano.parent-unlock.gate-closed', { area, subjectId });
        return 'closed';
      }
      opened(subjectId, result.areas ?? areas, validUntil, 'code');
      if (setupOn) {
        // A right code just now is what lets this parent's phone be enrolled; they approve it on the phone.
        askUnlockPhone({ deviceId, approverId: subjectId, enrol: true })
          .then((asked) => logger.info('piano.parent-unlock.phone-setup', { ok: asked?.ok === true, reason: asked?.reason ?? null }))
          .catch((error) => logger.warn('piano.parent-unlock.phone-setup-failed', { status: error?.status ?? null }));
      }
      return 'open';
    } catch (error) {
      setPadState({ busy: false, tone: 'error', lockedUntil: null, message: "Can't check the parent code right now. Try again soon." });
      logger.warn('piano.parent-unlock.check-failed', { area, status: error?.status ?? null, error: error?.message ?? String(error) });
      return 'error';
    }
  }, [pad, parents, deviceId, confirm, opened, setupOn, logger]);

  const askPhone = useCallback(async (approverId) => {
    if (!pad || phoneWait) return;
    const { subjectId } = pad;
    const areas = [...new Set([pad.area, ...areasFor(subjectId, parents ?? [])])];
    setPadState((s) => ({ ...s, message: 'Asking the phone…', tone: 'info' }));
    try {
      const asked = await askUnlockPhone({ subjectId, deviceId, areas, approverId });
      if (!asked?.ok) {
        setPadState((s) => ({ ...s, message: phoneMessage(asked?.reason), tone: 'error' }));
        return;
      }
      setPhoneWait({ approverId, requestId: asked.requestId, subjectId, areas });
      setPadState((s) => ({ ...s, message: 'Check the phone.', tone: 'info' }));
      logger.info('piano.parent-unlock.phone-asked', { approverId, subjectId });
    } catch (error) {
      setPadState((s) => ({ ...s, message: phoneMessage(null), tone: 'error' }));
      logger.warn('piano.parent-unlock.phone-failed', { status: error?.status ?? null });
    }
  }, [pad, phoneWait, parents, deviceId, logger]);

  // Waiting on a phone: poll until it answers; a yes still goes through the gate.
  useEffect(() => {
    if (!phoneWait || !pad) return undefined;
    let cancelled = false;
    const { requestId, subjectId, areas } = phoneWait;
    const stop = (reason) => {
      setPhoneWait(null);
      setPadState((s) => ({ ...s, message: phoneMessage(reason), tone: 'error' }));
    };
    const timer = setInterval(async () => {
      let answer;
      try {
        answer = await pollUnlockPhone({ requestId, deviceId });
      } catch {
        if (!cancelled) { clearInterval(timer); stop(null); }
        return;
      }
      if (cancelled || answer?.state === 'pending') return;
      clearInterval(timer);
      if (answer?.state !== 'open') { stop(answer?.state ?? null); return; }
      const validUntil = await confirm(subjectId, areas, answer.validUntil).catch(() => null);
      if (cancelled) return;
      if (!validUntil) { stop(null); return; }
      opened(subjectId, areas, validUntil, 'phone');
    }, PHONE_POLL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [phoneWait, pad, deviceId, confirm, opened]);

  const cancelPad = useCallback(() => {
    const onCancel = pad?.onCancel;
    if (pad) logger.info('piano.parent-unlock.cancelled', { area: pad.area });
    setPad(null);
    setPhoneWait(null);
    setSetupOn(false);
    onCancel?.();
  }, [pad, logger]);

  // While open: renew on use, lock after idleMs without any, and let go when the server's window ends.
  const idleMs = status?.idleMs ?? DEFAULT_IDLE_MS;
  useEffect(() => {
    if (!unlock) return undefined;
    let cancelled = false;
    const check = async () => {
      if (cancelled) return;
      const now = Date.now();
      const lastUse = Math.max(activitySignal.lastActivityAt(), unlock.openedAt ?? 0);
      if (now - lastUse >= idleMs || now >= unlock.validUntil) {
        logger.info('piano.parent-unlock.idle-lock', { idleFor: now - lastUse });
        // Quietly: whatever is open re-locks in place (a game asks again; the menu greys).
        lockAll('idle', { announce: false });
        return;
      }
      if (lastUse > lastRenewRef.current && now - lastRenewRef.current >= RENEW_EVERY_MS) {
        lastRenewRef.current = now;
        try {
          const renewed = await renewUnlock({ deviceId });
          if (cancelled) return;
          if (renewed?.ok) setUnlock((u) => (u ? { ...u, validUntil: renewed.validUntil } : u));
          else lockAll('renew-refused', { announce: false });
        } catch {
          if (!cancelled) lockAll('renew-failed', { announce: false });
        }
      }
    };
    const timer = setInterval(check, 5_000);
    const expiry = setTimeout(check, Math.max(0, unlock.validUntil - Date.now()) + 10);
    return () => { cancelled = true; clearInterval(timer); clearTimeout(expiry); };
  }, [unlock, idleMs, deviceId, lockAll, logger]);

  const anyUnlocked = Boolean(live);
  // Ready once the parent list answered (or could not be read) and the roster is in.
  const ready = status !== undefined && users.length > 0;
  const value = useMemo(() => ({
    isUnlocked, gamesLocked, requestUnlock, lockAll, anyUnlocked, lockSeq, ready,
  }), [isUnlocked, gamesLocked, requestUnlock, lockAll, anyUnlocked, lockSeq, ready]);

  const padProfile = pad ? resolveProfile(users, pad.subjectId) ?? { id: pad.subjectId, name: pad.subjectId } : null;
  const phones = pad ? Object.entries(status?.phones ?? {})
    .filter(([, state]) => state === 'ready')
    .map(([id]) => {
      const name = nameOf(resolveProfile(users, id));
      return { id, label: id === pad.subjectId ? 'my phone' : `${name ?? 'a parent'}'s phone` };
    }) : [];
  const setup = pad && status?.phones?.[pad.subjectId] === 'setup' ? { label: 'Set up my phone' } : null;
  return (
    <ParentUnlockContext.Provider value={value}>
      {children}
      <ParentCodePad
        open={!!pad}
        profile={padProfile}
        title={pad ? AREA_TITLE[pad.area] : undefined}
        backLabel="Cancel"
        busy={padState.busy}
        message={padState.message}
        tone={padState.tone}
        lockedUntil={padState.lockedUntil}
        onSubmit={submitCode}
        onCancel={cancelPad}
        phones={phones}
        waitingFor={phoneWait?.approverId ?? null}
        setup={setup}
        setupOn={setupOn}
        onAskPhone={askPhone}
        onToggleSetup={() => setSetupOn((on) => !on)}
      />
    </ParentUnlockContext.Provider>
  );
}

/** The kiosk's parent-locked areas; null outside the provider (the office screen, a bare test). */
export function useParentUnlock() {
  return useContext(ParentUnlockContext);
}

export default ParentUnlockContext;
