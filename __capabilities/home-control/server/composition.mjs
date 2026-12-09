import { TVControlAdapter } from "./adapters/tv/TVControlAdapter.mjs";
import { TaskerAdapter } from "./adapters/tasker/TaskerAdapter.mjs";
import { RemoteExecAdapter } from "./adapters/remote-exec/RemoteExecAdapter.mjs";

export function createHomeAutomationAdapters(config) {
  // `httpClient` is the system HttpClient the tasker adapter calls through. It
  // refuses to be built without one, so with none given it is left out (and
  // reported) instead of failing the whole composition.
  const { logger = console, haGateway: preloadedHaGateway, httpClient = null } = config;

  // Home Assistant gateway (provided by composition root)
  const haGateway = preloadedHaGateway ?? null;
  let tvAdapter = null;

  // TV control adapter (uses HA gateway)
  if (haGateway) {
    tvAdapter = new TVControlAdapter(
      { gateway: haGateway },
      { logger }
    );
  } else {
    logger.warn?.('homeAutomation.homeassistant.disabled', {
      reason: 'Missing baseUrl or token configuration'
    });
  }

  // Tasker adapter (optional)
  let taskerAdapter = null;
  if (config.tasker?.host && !httpClient) {
    logger.warn?.('homeAutomation.tasker.disabled', { reason: 'no http client' });
  } else if (config.tasker?.host) {
    taskerAdapter = new TaskerAdapter(
      {
        host: config.tasker.host,
        port: config.tasker.port
      },
      { httpClient, logger }
    );
  }

  // Remote exec adapter (optional)
  let remoteExecAdapter = null;
  if (config.remoteExec?.host) {
    remoteExecAdapter = new RemoteExecAdapter(
      {
        host: config.remoteExec.host,
        user: config.remoteExec.user,
        port: config.remoteExec.port,
        privateKey: config.remoteExec.privateKey,
        knownHostsPath: config.remoteExec.knownHostsPath
      },
      { logger }
    );
  }

  return {
    haGateway,
    tvAdapter,
    taskerAdapter,
    remoteExecAdapter
  };
}
