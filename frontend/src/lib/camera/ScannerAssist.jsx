import { useEffect, useRef, useState } from 'react';

// The intro hint shows this long once the camera is live, then fades out.
export const INTRO_HINT_MS = 5000;
const HINT_FADE_MS = 400;

const CHIP_STYLE = {
  minWidth: 44, minHeight: 44, padding: '0 0.85rem', borderRadius: 999, border: 0,
  background: '#000a', color: 'white', font: 'inherit', fontSize: '0.85rem', fontWeight: 600, // data-color: scrim chip
};

/**
 * The torch and lens buttons of a live scanner (useBarcodeScanner). Nothing
 * until the camera is live. `chipClassName` styles the buttons instead of the
 * default dark chips.
 */
export function ScannerControls({ scanner, chipClassName }) {
  if (scanner.cameraState !== 'live') return null;
  const lenses = scanner.lenses || [];
  const torch = scanner.torch || { available: false, on: false };
  const chip = chipClassName ? { className: chipClassName } : { style: CHIP_STYLE };
  return <>
    {torch.available && (
      <button type="button" {...chip} aria-pressed={torch.on} onClick={scanner.toggleTorch}>
        {torch.on ? 'Light on' : 'Light'}
      </button>
    )}
    {lenses.length > 1 && (
      <button type="button" {...chip} onClick={() => scanner.nextLens(1)}
        aria-label={`Lens ${scanner.lensIndex + 1} of ${lenses.length}. Try the next lens`}>
        Lens {scanner.lensIndex + 1}/{lenses.length}
      </button>
    )}
  </>;
}

/** 'shown' → 'fading' after INTRO_HINT_MS → 'gone', counted from when the camera went live. */
function useIntroHint(enabled, live) {
  const [phase, setPhase] = useState('shown');
  useEffect(() => {
    if (!enabled || !live) return undefined;
    setPhase('shown');
    const fade = setTimeout(() => setPhase('fading'), INTRO_HINT_MS);
    const gone = setTimeout(() => setPhase('gone'), INTRO_HINT_MS + HINT_FADE_MS);
    return () => { clearTimeout(fade); clearTimeout(gone); };
  }, [enabled, live]);
  return phase;
}

/**
 * Help for a barcode scanner's live preview, laid over it (useBarcodeScanner):
 *   - a tap focuses on that point, with a ring where it landed
 *   - a sideways swipe, or the lens button, opens the next back lens
 *   - the torch button, where the camera has one (`controls={false}` leaves the
 *     buttons to the caller, through ScannerControls)
 *   - a hint: by default once the camera has been live a while without a read;
 *     with `hint="intro"`, one short line for the first five seconds, then gone
 * The layer fills its positioned parent; the caller's own controls sit above it.
 */
export function ScannerAssist({ scanner, hintTop = 'calc(50% - min(11vw, 11dvh) - 4.5rem)', controls = true, hint = 'struggling', hintClassName }) {
  const start = useRef(null);
  const [ring, setRing] = useState(null);
  const live = scanner.cameraState === 'live';
  const introPhase = useIntroHint(hint === 'intro', live);
  if (!live) return null;
  const lenses = scanner.lenses || [];
  const many = lenses.length > 1;

  const down = (event) => {
    start.current = { x: event.clientX, y: event.clientY, at: Date.now() };
  };
  const up = (event) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    if (many && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      scanner.nextLens(dx < 0 ? 1 : -1);
      return;
    }
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
    const box = event.currentTarget.getBoundingClientRect();
    scanner.focusAt?.((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    setRing({ x: event.clientX - box.left, y: event.clientY - box.top, key: Date.now() });
  };

  return (
    <>
      <div aria-hidden="true" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { start.current = null; }}
        style={{ position: 'absolute', inset: 0, touchAction: 'pan-y' }}>
        {ring && (
          <div key={ring.key} style={{ position: 'absolute', left: ring.x - 32, top: ring.y - 32, width: 64, height: 64,
            border: '2px solid var(--ds-success)', borderRadius: '50%', pointerEvents: 'none',
            animation: 'scanner-assist-ring 900ms ease-out forwards' }} />
        )}
      </div>
      <style>{'@keyframes scanner-assist-ring{from{transform:scale(1.4);opacity:1}to{transform:scale(1);opacity:0}}'}</style>
      {controls && (
        <div style={{ position: 'absolute', top: '3.5rem', right: '1rem', display: 'flex', gap: '0.5rem', zIndex: 1 }}>
          <ScannerControls scanner={scanner} />
        </div>
      )}
      {hint === 'intro' && introPhase !== 'gone' && (
        <div className={hintClassName} data-fading={introPhase === 'fading' || undefined}
          style={{ opacity: introPhase === 'fading' ? 0 : 1, transition: `opacity ${HINT_FADE_MS}ms`, pointerEvents: 'none' }}>
          Tap barcode to focus{many ? ' · swipe for another lens' : ''}
        </div>
      )}
      {hint === 'struggling' && scanner.struggling && (
        <div role="status" style={{ position: 'absolute', left: '8%', right: '8%', top: hintTop, textAlign: 'center',
          color: 'white', fontSize: '0.9rem', lineHeight: 1.35, textShadow: '0 1px 6px black', pointerEvents: 'none' }}>
          Not reading? Hold it a hand&rsquo;s width away and tap the barcode to focus
          {many ? ', or swipe sideways for another lens' : ''}.
        </div>
      )}
    </>
  );
}

export default ScannerAssist;
