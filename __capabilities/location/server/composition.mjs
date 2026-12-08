/**
 * Location capability composition: the only place that builds this owner's
 * adapters and wires them into its use cases and routes. Backend services
 * (the HTTP client, user auth, the Home Assistant gateway, the harvester health
 * monitor, the scheduler) are injected by the backend's composition root.
 *
 * @module location/composition
 */
import { LocationSourceWatch } from './application/usecases/LocationSourceWatch.mjs';
import { IngestPoints } from './application/usecases/IngestPoints.mjs';
import { AuthorizeLocationDevice } from './application/usecases/AuthorizeLocationDevice.mjs';
import {
  SystemClock, HarvesterHealthSourceSink, HomeAssistantPresenceWitness, createGeoPulseStore,
  YamlIngestLedger, EventBusLocationEvents, DeviceTokenAuthorizer,
} from './adapters/index.mjs';
import { createLocationRouter } from './api/locationRouter.mjs';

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
 * @param {(deviceKey: string) => Object|null} [deps.deviceConfig] - a household device's entry
 * @param {(deviceKey: string, token: string) => true|string} [deps.checkDeviceToken] - the phone token check
 * @param {() => string} [deps.ledgerPath] - the ingest ledger file, without extension
 * @param {(topic: string, payload: Object) => void} [deps.publish] - the household event bus
 * @param {Object} [deps.adapters] - replacements for the built adapters (tests): {timeline, store, ledger}
 * @param {Object} [deps.logger]
 */
export function createLocationModule({
  httpClient, getUserAuth, listUsers,
  trackerFor = () => null, haGateway = () => null,
  recordSourceHealth = null, scheduler = null, now = () => Date.now(),
  heartbeatExpected = () => false,
  deviceConfig = () => null, checkDeviceToken = () => 'no_token_check', ledgerPath = null, publish = null,
  adapters = {}, logger = console,
}) {
  const moduleLogger = logger.child?.({ module: 'location' }) ?? logger;
  const clock = new SystemClock({ now });
  const vendor = adapters.timeline && adapters.store
    ? null
    : createGeoPulseStore({ getUserAuth, httpClient, now, logger: moduleLogger });
  const timeline = adapters.timeline ?? vendor.timeline;
  const store = adapters.store ?? vendor.store;
  const ledger = adapters.ledger ?? (ledgerPath ? new YamlIngestLedger({ basePath: ledgerPath }) : null);

  const authorizeDevice = new AuthorizeLocationDevice({
    authorizer: new DeviceTokenAuthorizer({ deviceConfig, checkToken: checkDeviceToken }),
    logger: moduleLogger,
  });
  const ingestPoints = ledger ? new IngestPoints({
    store, ledger, events: new EventBusLocationEvents({ publish }), clock, logger: moduleLogger,
  }) : null;
  const router = ingestPoints ? createLocationRouter({ authorizeDevice, ingestPoints }) : null;

  const sourceWatch = recordSourceHealth ? new LocationSourceWatch({
    timeline,
    witness: new HomeAssistantPresenceWitness({ trackerFor, gateway: haGateway, logger: moduleLogger }),
    sink: new HarvesterHealthSourceSink({ record: recordSourceHealth }),
    clock, listUsers, heartbeatExpected, logger: moduleLogger,
  }) : null;

  const stops = [];
  return {
    router,
    sourceWatch,
    ingestPoints,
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
