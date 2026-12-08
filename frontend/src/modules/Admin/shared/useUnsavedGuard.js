import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { useUnsavedGuardRegistry } from './useUnsavedGuardRegistry.js';
import getLogger from '../../../lib/logging/Logger.js';

let _logger;
function logger() {
  if (!_logger) _logger = getLogger().child({ component: 'unsaved-guard' });
  return _logger;
}

/**
 * useUnsavedGuard — register an editor's dirty state with the admin
 * unsaved-changes guard (audit C1).
 *
 * While `dirty` is true:
 *  - a `beforeunload` listener warns on tab close / hard reload
 *  - Admin navigation controls consult the shared registry before leaving
 *
 * The listener is attached ONLY while dirty and removed when dirty goes
 * false or the component unmounts.
 *
 * @param {boolean} dirty - current unsaved-changes state
 * @param {object} [options]
 * @param {string} [options.label] - identifying context for logs
 * @param {object} [options.context] - extra fields for the guard's log events (e.g. the record being edited)
 *
 * Guard events log at info so they reach the log store: when edits go
 * missing, these are the only record of whether the guard was armed and
 * whether the browser prompted.
 */
export function useUnsavedGuard(dirty, { label, onDiscard, context } = {}) {
  const contextRef = useRef(context);
  contextRef.current = context;
  const id = useId();
  const registry = useUnsavedGuardRegistry();

  // Keep the registry in sync with this consumer's dirty flag.
  useLayoutEffect(() => {
    if (!registry) return;
    registry.register(id, dirty, onDiscard);
  }, [registry, id, dirty, onDiscard]);

  // Remove this consumer from the registry on unmount.
  useEffect(() => {
    if (!registry) return undefined;
    return () => registry.unregister(id);
  }, [registry, id]);

  // beforeunload guard — attached only while dirty.
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (event) => {
      event.preventDefault();
      // Legacy spec requirement: setting returnValue triggers the prompt.
      event.returnValue = '';
      logger().info('unsaved_guard.prompted', { label, ...contextRef.current });
    };
    window.addEventListener('beforeunload', handler);
    logger().info('unsaved_guard.armed', { label, ...contextRef.current });
    return () => {
      window.removeEventListener('beforeunload', handler);
      logger().info('unsaved_guard.disarmed', { label, ...contextRef.current });
    };
  }, [dirty, label]);
}

export default useUnsavedGuard;
