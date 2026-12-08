/**
 * Location capability composition: the only place that builds this owner's
 * adapters and wires them into its use cases and routes. Backend services
 * (the HTTP client, user auth, the Home Assistant gateway, the harvester health
 * monitor, the scheduler) are injected by the backend's composition root.
 *
 * @module location/composition
 */
import { LocationSourceWatch } from './application/usecases/LocationSourceWatch.mjs';
import {
  SystemClock, HarvesterHealthSourceSink, HomeAssistantPresenceWitness, createGeoPulseStore,
} from './adapters/index.mjs';

const WATCH_INTERVAL_MS = 15 * 60 * 1000;

/**
 * @param {Object} deps
 * @param {{get: Function, post: Function}} deps.httpClient
 * @param {(service: string, user: string) => Object|null} deps.getUserAuth - per-user auth files
 * @param {() => string[]} deps.listUsers - household usernames
 * @param {(user: string) => string|null} [deps.trackerFor] - the user's companion device tracker entity
 * @param {() => Object|null} [deps.haGateway] - Home Assistant gateway, resolved per read
 * @param {(event: {serviceId: string, result: Object}) => unknown} [deps.recordSourceHealth] - harvester health monitor
 * @param {{every: (ms: number, task: Function) => Function}} [deps.scheduler]
 * @param {() => number} [deps.now]
 * @param {(user: string) => boolean} [deps.heartbeatExpected] - the user's phone sends hourly heartbeats
 * @param {Object} [deps.adapters] - replacements for the built adapters (tests): {timeline}
 * @param {Object} [deps.logger]
 */
export function createLocationModule({
  httpClient, getUserAuth, listUsers,
  trackerFor = () => null, haGateway = () => null,
  recordSourceHealth = null, scheduler = null, now = () => Date.now(),
  heartbeatExpected = () => false, adapters = {}, logger = console,
}) {
  const moduleLogger = logger.child?.({ module: 'location' }) ?? logger;
  const clock = new SystemClock({ now });
  const store = adapters.timeline ? null : createGeoPulseStore({ getUserAuth, httpClient, now, logger: moduleLogger });
  const timeline = adapters.timeline ?? store.timeline;

  const sourceWatch = recordSourceHealth ? new LocationSourceWatch({
    timeline,
    witness: new HomeAssistantPresenceWitness({ trackerFor, gateway: haGateway, logger: moduleLogger }),
    sink: new HarvesterHealthSourceSink({ record: recordSourceHealth }),
    clock, listUsers, heartbeatExpected, logger: moduleLogger,
  }) : null;

  const stops = [];
  return {
    sourceWatch,
    /**
     * Start timers. The gap watch runs only in the copy that owns the data (the
     * container or a token writer), like the harvester health monitor itself.
     * @param {{watch?: boolean}} [options]
     */
    start({ watch = false } = {}) {
      if (watch && sourceWatch && scheduler?.every) {
        stops.push(scheduler.every(WATCH_INTERVAL_MS, () => { void sourceWatch.run(); }));
        moduleLogger.info?.('location.watch.started', { intervalMinutes: WATCH_INTERVAL_MS / 60000 });
      } else {
        moduleLogger.info?.('location.watch.disabled', { reason: watch ? 'no scheduler or monitor' : 'not the data owner' });
      }
    },
    stop() {
      while (stops.length) stops.pop()?.();
    },
  };
}

export default createLocationModule;
