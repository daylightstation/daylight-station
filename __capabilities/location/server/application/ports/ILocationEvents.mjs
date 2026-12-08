/**
 * ILocationEvents: tells the rest of the house that location news arrived.
 * Events never carry coordinates.
 *
 * @module location/application/ports/ILocationEvents
 */
export class ILocationEvents {
  /**
   * A phone's batch was accepted (once per batch, never on a resend).
   * @param {{user: string, batchId: string, points: number, events: number, newestAt: string|null}} _event
   */
  pointsReceived(_event) { throw new Error('ILocationEvents.pointsReceived must be implemented'); }
}
export default ILocationEvents;
