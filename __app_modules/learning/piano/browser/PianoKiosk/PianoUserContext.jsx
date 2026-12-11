import { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { DaylightAPI } from '../../../../../frontend/src/lib/api.mjs';
import { getUser } from '../../../../../frontend/src/lib/auth.js';
import getLogger from '../../../../../frontend/src/lib/logging/Logger.js';
import { resolveProfile, GUEST_PROFILE } from './pianoUser.js';
import { KIOSK_DEVICE_ID } from './kioskDeviceIdentity.js';
import { activitySignal } from './activitySignal.js';
import ParentCodePad from './ParentCodePad.jsx';
import {
  DEFAULT_IDLE_MS, PHONE_POLL_MS, RENEW_EVERY_MS, askParentPhone, fetchParentPresenceStatus, lockParentPresence,
  pollParentPhone, presenceDeviceId, readAdultProfileDecision, renewParentPresence, requiresParentPresence, submitParentCode,
} from './parentPresence.js';

/** What the pad says when the phone does not open the profile. */
function phoneMessage(reason) {
  return ({
    'not-enrolled': 'No phone is set up yet. Enter the code.',
    'already-open': 'Your phone was asked already. Check it.',
    limit: 'Too many phone asks today. Enter the code.',
    refused: 'Not approved on the phone. Try again.',
    expired: 'No answer from the phone. Try again.',
  })[reason] ?? "Can't reach your phone. Enter the code.";
}

/**
 * Piano roster + current player.
 *
 * The piano kiosk has a roster (household.yml → users). Whoever is sitting
 * down picks themselves; their recordings, lesson progress, and preferences are
 * all scoped to that user on the backend. The selection persists per piano (so a
 * given kiosk remembers who used it last) and defaults to the first on the roster.
 *
 * A PARENT'S PROFILE IS GATED on the shared kiosk (State Gates entitlement
 * `piano.adult-profile`; see parentPresence.js). On 2026-12 a parent picked
 * their profile, walked away, and a child played games under it, past the
 * schoolwork gate parents are not under. So every route to an active parent
 * profile — the picker, the chip, the home desk's cards, a restored selection, a
 * `?user=` URL, a launch command — goes through `setCurrentUser` or the restore
 * below, and both hold one invariant: a parent is current only while this
 * provider holds a live grant for them on this kiosk, got by entering the code
 * just now. The grant lives in memory only, so a reload always asks again; it
 * ends after `idleMs` (5 minutes) without a touch, a key or a note, when the
 * server's window runs out, or when a renewal is refused. Then the kiosk goes
 * back to whoever played before (or Guest). Children are never asked.
 */
const PianoUserContext = createContext(null);

const signedInUserId = () => {
  try { return getUser()?.sub ?? null; } catch { return null; }
};

export function PianoUserProvider({ pianoId, children }) {
  const [users, setUsers] = useState([]);
  const [currentUser, setCurrent] = useState(null);
  const storeKey = `piano:user:${pianoId || 'default'}`;
  const logger = useMemo(() => getLogger().child({ component: 'piano-user' }), []);
  const deviceId = useMemo(() => presenceDeviceId(KIOSK_DEVICE_ID), []);

  // Who the code stands for (server), `undefined` while asking, `null` when it cannot be read.
  const [presenceStatus, setPresenceStatus] = useState(undefined);
  // The one live grant: { id, validUntil }. Memory only, never persisted.
  const [grant, setGrant] = useState(null);
  // A parent waiting on the pad: { id, then }.
  const [pending, setPending] = useState(null);
  const [padState, setPadState] = useState({ busy: false, message: null, tone: 'info', lockedUntil: null });
  // The phone method: the request this pad is waiting on, and whether the next right code also sets up a phone.
  const [phoneWait, setPhoneWait] = useState(null);
  const [setupPhone, setSetupPhone] = useState(false);
  // Who played before the parent, to go back to.
  const previousRef = useRef(null);
  // When this grant was last renewed (kept across the effect re-running on each renewal).
  const lastRenewRef = useRef(0);

  // Load the roster, retrying transient failures: kiosks reload exactly when
  // the backend restarts (deploys), and a single failed fetch used to leave
  // the tab userless until a manual reload (audit F6). Bounded backoff, then
  // give up (the tab is likely offline for good).
  const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000];
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    let attempt = 0;
    const load = () => {
      DaylightAPI('api/v1/piano/users')
        .then((r) => { if (!cancelled) setUsers(Array.isArray(r?.users) ? r.users : []); })
        .catch(() => {
          if (cancelled || attempt >= RETRY_DELAYS_MS.length) return;
          const delay = RETRY_DELAYS_MS[attempt];
          attempt += 1;
          logger.warn('piano.user.roster-retry', { attempt, delay });
          timer = setTimeout(load, delay);
        });
    };
    load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-once fetch loop
  }, []);

  // Who the parent code stands for. Re-asked when it fails (the kiosk stays closed meanwhile).
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const load = () => {
      fetchParentPresenceStatus()
        .then((s) => { if (!cancelled) setPresenceStatus(s && Array.isArray(s.parents) ? s : null); })
        .catch((error) => {
          if (cancelled) return;
          logger.warn('piano.parent-code.status-failed', { error: error?.message ?? String(error) });
          setPresenceStatus(null);
          timer = setTimeout(load, 30_000);
        });
    };
    load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [logger]);

  const needsPresence = useCallback((id) => requiresParentPresence(
    users.find((u) => u.id === id) ?? (id ? { id } : null),
    { status: presenceStatus, kioskDeviceId: KIOSK_DEVICE_ID, signedInUserId: signedInUserId() },
  ), [users, presenceStatus]);
  const hasGrant = useCallback((id) => grant?.id === id && grant.validUntil > Date.now(), [grant]);

  /**
   * Whoever may be current with no code: the last player, if they need none,
   * else nobody (Guest), so "who's playing" asks. Never a child nobody chose:
   * their play would be credited to them.
   */
  const fallbackFor = useCallback((preferred) => {
    if (preferred && preferred !== GUEST_PROFILE.id && users.some((u) => u.id === preferred) && !needsPresence(preferred)) return preferred;
    return GUEST_PROFILE.id;
  }, [users, needsPresence]);

  // Restore the last player for this piano once the roster loads. A persisted
  // 'guest' is a deliberate "stepping away" state (screen-off / dismissed
  // prompt) and must survive reloads — falling back to users[0] here would
  // silently credit the first roster user (audit F3). A parent is never
  // restored: no grant survives a reload. A `?user=` naming a parent opens the
  // pad over the fallback instead.
  const restoredRef = useRef(false);
  const currentRef = useRef(currentUser);
  currentRef.current = currentUser;
  useEffect(() => {
    if (!users.length) return;
    let saved = null;
    let requested = null;
    try { saved = localStorage.getItem(storeKey); } catch { /* private mode */ }
    try { requested = new URLSearchParams(window.location.search).get('user'); } catch { /* no location */ }
    const known = (id) => id === GUEST_PROFILE.id || users.some((u) => u.id === id);
    const firstRestore = !restoredRef.current;
    restoredRef.current = true;
    const prev = currentRef.current;
    let next;
    if (firstRestore && requested && known(requested)) next = requested;
    else if (prev && known(prev)) next = prev;
    else if (saved && known(saved)) next = saved;
    else next = users[0].id;
    if (needsPresence(next) && !hasGrant(next)) {
      if (firstRestore && next === requested) setPending({ id: requested, then: null });
      next = fallbackFor([prev, saved].find((id) => id && id !== next) ?? null);
    }
    setCurrent(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore on roster load; the invariant below covers later changes
  }, [users, storeKey]);

  // THE INVARIANT. Whatever made a parent current (a late status answer, an
  // expired grant, a launch command racing the pad), they stay only with a live grant.
  useEffect(() => {
    if (!currentUser || !users.length) return;
    if (!needsPresence(currentUser) || hasGrant(currentUser)) return;
    const back = fallbackFor(previousRef.current);
    logger.info('piano.parent-code.relocked', { id: currentUser, reason: grant?.id === currentUser ? 'expired' : 'no-grant', to: back });
    setCurrent(back);
  }, [currentUser, users, needsPresence, hasGrant, fallbackFor, grant, logger]);

  const persist = useCallback((id) => {
    try { localStorage.setItem(storeKey, id); } catch { /* private mode */ }
  }, [storeKey]);

  /**
   * Pick a player. Returns true when they are current now; false when a parent
   * must enter the code first (the pad opens, and `then` runs once they have).
   */
  const setCurrentUser = useCallback((id, { then = null } = {}) => {
    if (needsPresence(id) && !hasGrant(id)) {
      logger.info('piano.parent-code.asked', { id });
      setPadState({ busy: false, message: null, tone: 'info', lockedUntil: presenceStatus?.lockedOutUntil ?? null });
      setPhoneWait(null);
      setSetupPhone(false);
      setPending({ id, then });
      // Fresh phone states (one may have been set up since), without holding the pad.
      fetchParentPresenceStatus()
        .then((s) => { if (s && Array.isArray(s.parents)) setPresenceStatus(s); })
        .catch(() => { /* the loaded status stands */ });
      return false;
    }
    setCurrent((prev) => {
      if (prev && prev !== id && !needsPresence(prev)) previousRef.current = prev;
      return id;
    });
    // A parent is never written to storage: a reload must ask again, and must not hand their profile to whoever is next.
    if (!needsPresence(id)) persist(id);
    logger.info('piano.user.select', { id });
    return true;
  }, [needsPresence, hasGrant, presenceStatus, persist, logger]);

  const endGrant = useCallback((reason) => {
    setGrant((g) => {
      if (g) lockParentPresence({ subjectId: g.id, deviceId, reason }).catch(() => { /* the window runs out on its own */ });
      return null;
    });
  }, [deviceId]);

  /**
   * The parent is done: one tap, no code. Gives the grant back on the server,
   * drops to nobody (Guest, written down so a reload keeps it) and bumps
   * `lockSeq`, which the shell answers by leaving any game and asking "who's
   * playing". False when no parent profile is open (a child has nothing to lock).
   */
  const [lockSeq, setLockSeq] = useState(0);
  const lockParent = useCallback((source = 'unknown') => {
    if (!grant || currentRef.current !== grant.id) return false;
    logger.info('piano.parent-code.manual-lock', { id: grant.id, source: String(source).slice(0, 48) });
    endGrant('manual');
    previousRef.current = null;
    setCurrent(GUEST_PROFILE.id);
    persist(GUEST_PROFILE.id);
    setLockSeq((n) => n + 1);
    return true;
  }, [grant, endGrant, persist, logger]);

  /** The gate said yes: the parent is current, with a grant held in memory only. */
  const openFor = useCallback((id, then, validUntil, method) => {
    lastRenewRef.current = Date.now();
    setGrant({ id, validUntil, openedAt: lastRenewRef.current });
    setPending(null);
    setPhoneWait(null);
    setPadState({ busy: false, message: null, tone: 'info', lockedUntil: null });
    setCurrent((prev) => {
      if (prev && prev !== id && !needsPresence(prev)) previousRef.current = prev;
      return id;
    });
    logger.info('piano.parent-code.opened', { id, method });
    then?.();
  }, [needsPresence, logger]);

  const submitCode = useCallback(async (code) => {
    if (!pending) return null;
    const { id, then } = pending;
    setPadState((s) => ({ ...s, busy: true, message: null }));
    try {
      const result = await submitParentCode({ subjectId: id, deviceId, code });
      if (!result?.ok) {
        const lockedUntil = result?.lockedOutUntil ?? null;
        setPadState({ busy: false, tone: 'error', lockedUntil, message: result?.reason === 'locked' ? null : 'That code did not work. Try again.' });
        logger.info('piano.parent-code.refused', { id, reason: result?.reason ?? 'unknown' });
        return 'wrong';
      }
      // Ask the gate, not the verify answer: the profile opens on State Gates' decision.
      const decision = await readAdultProfileDecision({ subjectId: id, deviceId });
      if (!decision) {
        setPadState({ busy: false, tone: 'error', lockedUntil: null, message: 'The code was right, but the parent gate is not on. Tell the household admin.' });
        logger.warn('piano.parent-code.gate-closed', { id });
        return 'closed';
      }
      openFor(id, then, decision.validUntil ?? result.validUntil, 'code');
      if (setupPhone) {
        // A right code just now is what lets this parent's phone be enrolled; they approve it on the phone.
        askParentPhone({ subjectId: id, deviceId, enrol: true })
          .then((asked) => logger.info('piano.parent-code.phone-setup', { id, ok: asked?.ok === true, reason: asked?.reason ?? null }))
          .catch((error) => logger.warn('piano.parent-code.phone-setup-failed', { id, status: error?.status ?? null }));
      }
      return 'open';
    } catch (error) {
      const message = error?.status === 403
        ? 'This profile cannot be opened with the parent code.'
        : "Can't check the parent code right now. Try again soon.";
      setPadState({ busy: false, tone: 'error', lockedUntil: null, message });
      logger.warn('piano.parent-code.check-failed', { id, status: error?.status ?? null, error: error?.message ?? String(error) });
      return 'error';
    }
  }, [pending, deviceId, openFor, setupPhone, logger]);

  const cancelPad = useCallback(() => {
    if (pending) logger.info('piano.parent-code.cancelled', { id: pending.id });
    setPending(null);
    setPhoneWait(null);
    setSetupPhone(false);
  }, [pending, logger]);

  const askPhone = useCallback(async () => {
    if (!pending || phoneWait) return;
    const { id } = pending;
    setPadState((s) => ({ ...s, message: 'Asking your phone…', tone: 'info' }));
    try {
      const asked = await askParentPhone({ subjectId: id, deviceId });
      if (!asked?.ok) {
        setPadState((s) => ({ ...s, message: phoneMessage(asked?.reason), tone: 'error' }));
        logger.info('piano.parent-code.phone-refused', { id, reason: asked?.reason ?? 'unknown' });
        return;
      }
      setPhoneWait({ id, requestId: asked.requestId });
      setPadState((s) => ({ ...s, message: 'Check your phone.', tone: 'info' }));
      logger.info('piano.parent-code.phone-asked', { id });
    } catch (error) {
      setPadState((s) => ({ ...s, message: phoneMessage(null), tone: 'error' }));
      logger.warn('piano.parent-code.phone-failed', { id, status: error?.status ?? null, error: error?.message ?? String(error) });
    }
  }, [pending, phoneWait, deviceId, logger]);

  // Waiting on the phone: poll until it answers; a yes still goes through the gate.
  useEffect(() => {
    if (!phoneWait || !pending || pending.id !== phoneWait.id) return undefined;
    let cancelled = false;
    const { id, requestId } = phoneWait;
    const { then } = pending;
    const stop = (reason) => {
      setPhoneWait(null);
      setPadState((s) => ({ ...s, message: phoneMessage(reason), tone: 'error' }));
      logger.info('piano.parent-code.phone-ended', { id, reason });
    };
    const timer = setInterval(async () => {
      let answer;
      try {
        answer = await pollParentPhone({ requestId, subjectId: id, deviceId });
      } catch {
        if (!cancelled) { clearInterval(timer); stop(null); }
        return;
      }
      if (cancelled || answer?.state === 'pending') return;
      clearInterval(timer);
      if (answer?.state !== 'open') { stop(answer?.state ?? null); return; }
      const decision = await readAdultProfileDecision({ subjectId: id, deviceId }).catch(() => null);
      if (cancelled) return;
      if (!decision) { stop(null); return; }
      openFor(id, then, decision.validUntil ?? answer.validUntil, 'phone');
    }, PHONE_POLL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [phoneWait, pending, deviceId, openFor, logger]);

  // While a parent is current: renew on use, lock after idleMs without any, and
  // let go the moment the server's window ends.
  const idleMs = presenceStatus?.idleMs ?? DEFAULT_IDLE_MS;
  useEffect(() => {
    if (!grant || currentUser !== grant.id) return undefined;
    let cancelled = false;
    const check = async () => {
      if (cancelled) return;
      const now = Date.now();
      // Entering the code is use, whatever the activity signal saw.
      const lastUse = Math.max(activitySignal.lastActivityAt(), grant.openedAt ?? 0);
      const idleFor = now - lastUse;
      if (idleFor >= idleMs || now >= grant.validUntil) {
        logger.info('piano.parent-code.idle-lock', { id: grant.id, idleFor });
        endGrant('idle');
        return;
      }
      if (lastUse > lastRenewRef.current && now - lastRenewRef.current >= RENEW_EVERY_MS) {
        lastRenewRef.current = now;
        try {
          const renewed = await renewParentPresence({ subjectId: grant.id, deviceId });
          if (cancelled) return;
          if (renewed?.ok) setGrant((g) => (g && g.id === grant.id ? { ...g, validUntil: renewed.validUntil } : g));
          else endGrant('renew-refused');
        } catch {
          if (!cancelled) endGrant('renew-failed');
        }
      }
    };
    const timer = setInterval(check, 5_000);
    const expiry = setTimeout(check, Math.max(0, grant.validUntil - Date.now()) + 10);
    return () => { cancelled = true; clearInterval(timer); clearTimeout(expiry); };
  }, [grant, currentUser, idleMs, deviceId, endGrant, logger]);

  // Leaving a parent's profile (a pick, Guest, screen-off) gives the grant back at once.
  useEffect(() => {
    if (grant && currentUser && currentUser !== grant.id) endGrant('switched');
  }, [currentUser, grant, endGrant]);

  const currentProfile = useMemo(
    () => resolveProfile(users, currentUser),
    [users, currentUser],
  );

  const parentUnlocked = !!grant && currentUser === grant.id;
  const value = useMemo(
    () => ({ users, currentUser, currentProfile, setCurrentUser, parentUnlocked, lockParent, lockSeq }),
    [users, currentUser, currentProfile, setCurrentUser, parentUnlocked, lockParent, lockSeq],
  );
  const pendingProfile = pending ? resolveProfile(users, pending.id) ?? { id: pending.id, name: pending.id } : null;
  const backProfile = resolveProfile(users, currentUser);
  return (
    <PianoUserContext.Provider value={value}>
      {children}
      <ParentCodePad
        open={!!pending}
        profile={pendingProfile}
        backLabel={backProfile && backProfile.id !== pending?.id ? `Back to ${backProfile.group_label || backProfile.name}` : 'Cancel'}
        busy={padState.busy}
        message={padState.message}
        tone={padState.tone}
        lockedUntil={padState.lockedUntil}
        onSubmit={submitCode}
        onCancel={cancelPad}
        phone={(pending && presenceStatus?.phones?.[pending.id]) || 'none'}
        phoneWaiting={!!phoneWait}
        setupPhone={setupPhone}
        onAskPhone={askPhone}
        onToggleSetup={() => setSetupPhone((on) => !on)}
      />
    </PianoUserContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- usePianoUser is co-located with its Context/Provider (standard pattern); 41 consumers, splitting out of scope for a lint pass
export function usePianoUser() {
  const ctx = useContext(PianoUserContext);
  if (!ctx) throw new Error('usePianoUser must be used within a PianoUserProvider');
  return ctx;
}

export default PianoUserContext;
