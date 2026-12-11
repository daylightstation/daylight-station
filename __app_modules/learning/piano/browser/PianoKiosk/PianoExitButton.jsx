import { useInRouterContext, useLocation, useNavigate } from 'react-router-dom';
import getLogger from '../../../../../frontend/src/lib/logging/Logger.js';
import Icon from '../ui/icons/Icon.jsx';
import { usePianoKioskConfigOptional } from './PianoConfig.jsx';
import { usePianoFullscreen } from './PianoFullscreenContext.jsx';
import { PIANO_MODES } from './pianoModes.js';

let _logger;
function logger() {
  if (!_logger) _logger = getLogger().child({ component: 'piano-exit' });
  return _logger;
}

/**
 * Where one tap on the way out goes: from anywhere inside a mode, that mode's
 * index (a game → the games list); from a mode's index, home; from home,
 * nowhere — there is nothing to leave. The same step the header's mode crumb
 * takes, so the two never disagree.
 *
 * @returns {{to: string, label: string}|null}
 */
export function exitTargetFor(pathname, basePath) {
  if (typeof pathname !== 'string' || typeof basePath !== 'string') return null;
  const base = basePath.replace(/\/$/, '');
  if (pathname !== base && !pathname.startsWith(`${base}/`)) return null;
  const segments = pathname.slice(base.length).split('/').filter(Boolean);
  if (segments.length === 0) return null;
  if (segments.length === 1) return { to: base || '/', label: 'Home' };
  const mode = PIANO_MODES.find((entry) => entry.id === segments[0]);
  return { to: `${base}/${segments[0]}`, label: mode?.label ?? 'Back' };
}

/**
 * The way out while the header is gone. Full screen takes the breadcrumb away,
 * and before this the only thing left was an unlabelled shrink icon — a child
 * at the piano tablet read it as "make it smaller", not "leave", and stayed
 * put. This says where it goes, in words, at a size a finger finds.
 *
 * Kiosk only: outside the piano kiosk's full-screen provider (the office wall
 * screen, driven from its keypad) it draws nothing.
 *
 * @param {string} [className] - the host's button class
 * @param {string} [source] - where it was pressed, for the log
 */
export default function PianoExitButton(props) {
  const { available } = usePianoFullscreen();
  const basePath = usePianoKioskConfigOptional()?.basePath ?? null;
  // A board game mounted bare (tests, a screen without routes) has no router to leave through.
  const routed = useInRouterContext();
  return available && basePath && routed ? <RoutedExit {...props} basePath={basePath} /> : null;
}

function RoutedExit({ className = '', source = 'unknown', basePath }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const target = exitTargetFor(pathname, basePath);
  if (!target) return null;
  return (
    <button
      type="button"
      className={`piano-exit-button ${className}`.trim()}
      aria-label={`Back to ${target.label}`}
      onClick={() => {
        logger().info('piano.kiosk-exit', { from: pathname, to: target.to, source });
        navigate(target.to);
      }}
    >
      <span className="piano-exit-button__chevron" aria-hidden><Icon name="chevron-down" /></span>
      <span className="piano-exit-button__label">{target.label}</span>
    </button>
  );
}
