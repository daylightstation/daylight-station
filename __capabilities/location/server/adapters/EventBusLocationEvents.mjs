/**
 * EventBusLocationEvents: ILocationEvents on the household event bus, topic
 * `location` (WebSocket subscribers see it). Never carries coordinates.
 *
 * @module location/adapters/EventBusLocationEvents
 */
import { ILocationEvents } from '../application/ports/ILocationEvents.mjs';

export const LOCATION_TOPIC = 'location';

export class EventBusLocationEvents extends ILocationEvents {
  #publish;

  /** @param {{publish: (topic: string, payload: Object) => void}} deps - the bus's publish, bound */
  constructor({ publish }) {
    super();
    this.#publish = typeof publish === 'function' ? publish : null;
  }

  pointsReceived({ user, batchId, points, events, newestAt }) {
    this.#publish?.(LOCATION_TOPIC, { type: 'location.points.received', user, batchId, points, events, newestAt });
  }
}

export default EventBusLocationEvents;
