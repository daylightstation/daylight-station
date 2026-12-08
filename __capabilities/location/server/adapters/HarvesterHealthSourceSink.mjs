/**
 * HarvesterHealthSourceSink: ISourceHealthSink over the household harvester
 * health monitor, injected as its `record` function. Each user is its own
 * health entry, `location-<user>`, so a stopped phone gets the same push,
 * stored state and recovery card as any data source.
 *
 * A reading becomes a successful result that carries `latestAt` (the newest
 * point) and `staleOverride` (the gap verdict, used instead of the monitor's
 * day rule). A failure to read becomes an error result, counted toward the
 * monitor's failure threshold.
 *
 * @module location/adapters/HarvesterHealthSourceSink
 */
import { ISourceHealthSink } from '../application/ports/ISourceHealthSink.mjs';

export const LOCATION_HEALTH_PREFIX = 'location-';

export class HarvesterHealthSourceSink extends ISourceHealthSink {
  #record;

  /** @param {{record: (event: {serviceId: string, result: Object}) => unknown}} deps */
  constructor({ record }) {
    super();
    if (typeof record !== 'function') throw new TypeError('HarvesterHealthSourceSink requires record');
    this.#record = record;
  }

  async report({ user, latestAt = null, gap = false, error = null }) {
    const serviceId = `${LOCATION_HEALTH_PREFIX}${user}`;
    const result = error
      ? { status: 'error', error }
      : { status: 'success', latestAt, staleOverride: Boolean(gap) };
    await this.#record({ serviceId, result });
  }
}

export default HarvesterHealthSourceSink;
