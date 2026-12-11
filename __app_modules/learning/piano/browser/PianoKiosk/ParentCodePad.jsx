import { useCallback, useEffect, useRef, useState } from 'react';
import ProfileAvatar from '../../../../../frontend/src/lib/identity/ProfileAvatar.jsx';
import './ParentCodePad.scss';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const LENGTH = 6;
// The sixth digit submits after a short settle, so an overshoot can still be taken back.
const SETTLE_MS = 250;

/**
 * The parent code pad: six digits from the parent's authenticator, for a
 * parent's profile on the shared piano kiosk.
 *
 * Presentational. The pad keeps the digits only until they are sent (it empties
 * on submit, so nobody walking up finds a half-typed code), shows no digit once
 * sent, and never decides anything: `onSubmit(code)` asks the server and the
 * owner says what happened through `message` / `lockedUntil`.
 *
 * Opaque full-screen surface (the kiosk design standard: no translucency), laid
 * out for 1280x800 landscape: who and why on the left, the keys on the right.
 * Cancel goes back to whoever was playing before.
 *
 * `phone`: `ready` offers "Approve on my phone" (the parent's enrolled phone
 * asks for their fingerprint); `setup` offers "Set up my phone", which makes
 * the next right code also enrol their phone; `none` shows neither.
 */
export default function ParentCodePad({
  open, profile, backLabel = 'Back', busy = false, message = null, tone = 'info',
  lockedUntil = null, onSubmit, onCancel, now = () => Date.now(),
  phone = 'none', phoneWaiting = false, setupPhone = false, onAskPhone, onToggleSetup,
}) {
  const [entry, setEntry] = useState('');
  const [shake, setShake] = useState(0);
  const [clock, setClock] = useState(() => now());
  const submitRef = useRef(null);

  useEffect(() => { if (!open) setEntry(''); }, [open]);

  const locked = lockedUntil != null && lockedUntil > clock;
  useEffect(() => {
    if (!open || lockedUntil == null) return undefined;
    setClock(now());
    const timer = setInterval(() => setClock(now()), 1000);
    return () => clearInterval(timer);
  }, [open, lockedUntil, now]);

  const disabled = busy || locked;
  const press = useCallback((digit) => {
    if (disabled) return;
    setEntry((current) => (current.length >= LENGTH ? current : current + digit));
  }, [disabled]);
  const back = useCallback(() => { if (!disabled) setEntry((c) => c.slice(0, -1)); }, [disabled]);
  const clear = useCallback(() => { if (!disabled) setEntry(''); }, [disabled]);

  submitRef.current = async () => {
    if (disabled || entry.length !== LENGTH) return;
    const code = entry;
    setEntry('');
    const verdict = await onSubmit?.(code);
    if (verdict === 'wrong') setShake((n) => n + 1);
  };
  useEffect(() => {
    if (entry.length !== LENGTH) return undefined;
    const timer = setTimeout(() => submitRef.current?.(), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [entry]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (/^\d$/.test(event.key)) { event.preventDefault(); press(event.key); }
      else if (event.key === 'Backspace') { event.preventDefault(); back(); }
      else if (event.key === 'Escape') { event.preventDefault(); onCancel?.(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, press, back, onCancel]);

  if (!open || !profile) return null;
  const name = profile.group_label || profile.name || 'Parent';
  const secondsLeft = locked ? Math.max(1, Math.ceil((lockedUntil - clock) / 1000)) : 0;
  const status = locked
    ? `Too many tries. Try again in ${secondsLeft >= 60 ? `${Math.ceil(secondsLeft / 60)} min` : `${secondsLeft} s`}.`
    : busy ? 'Checking…' : message;
  return (
    <div className="piano-parentcode" role="dialog" aria-modal="true" aria-label={`Parent code for ${name}`} data-testid="parent-code-pad">
      <div className="piano-parentcode__panel">
        <section className="piano-parentcode__who">
          <ProfileAvatar id={profile.id} name={profile.name} size={192} />
          <h2 className="piano-parentcode__title">{name}</h2>
          <p className="piano-parentcode__hint">
            {phoneWaiting ? 'Approve on your phone, or enter the parent code.'
              : setupPhone ? 'Enter the code, then approve on your phone.'
                : 'Enter the parent code from your authenticator.'}
          </p>
          <div
            key={shake}
            className={`piano-parentcode__slots${shake ? ' is-shaking' : ''}`}
            data-testid="parent-code-slots"
            aria-label={`${entry.length} of ${LENGTH} digits`}
          >
            {Array.from({ length: LENGTH }, (_, i) => (
              <span key={i} className={`piano-parentcode__slot${i < entry.length ? ' is-filled' : ''}`} />
            ))}
          </div>
          <p className={`piano-parentcode__status is-${locked ? 'error' : tone}`} role="status" aria-live="polite">{status ?? ''}</p>
          <div className="piano-parentcode__actions">
            {phone === 'ready' && (
              <button
                type="button"
                className="piano-parentcode__phone"
                disabled={disabled || phoneWaiting}
                onClick={() => onAskPhone?.()}
                data-testid="parent-code-phone"
              >
                {phoneWaiting ? 'Waiting for your phone…' : 'Approve on my phone'}
              </button>
            )}
            {phone === 'setup' && (
              <button
                type="button"
                className={`piano-parentcode__phone${setupPhone ? ' is-on' : ''}`}
                aria-pressed={setupPhone}
                disabled={disabled}
                onClick={() => onToggleSetup?.()}
                data-testid="parent-code-setup-phone"
              >
                {setupPhone ? 'Phone set-up: on' : 'Set up my phone'}
              </button>
            )}
            <button type="button" className="piano-parentcode__cancel" onClick={() => onCancel?.()}>
              {backLabel}
            </button>
          </div>
        </section>
        <section className="piano-parentcode__pad" aria-label="Number pad">
          {KEYS.map((digit) => (
            <button key={digit} type="button" className="piano-parentcode__key" disabled={disabled} onClick={() => press(digit)}>{digit}</button>
          ))}
          <button type="button" className="piano-parentcode__key piano-parentcode__key--word" disabled={disabled} onClick={clear}>Clear</button>
          <button type="button" className="piano-parentcode__key" disabled={disabled} onClick={() => press('0')}>0</button>
          <button type="button" className="piano-parentcode__key piano-parentcode__key--word" disabled={disabled} onClick={back} aria-label="Delete last digit">Delete</button>
        </section>
      </div>
    </div>
  );
}
