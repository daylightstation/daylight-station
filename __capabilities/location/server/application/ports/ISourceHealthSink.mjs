/**
 * ISourceHealthSink: where the gap check reports each user's source health.
 * The household's existing health monitor (pushes, stored state, recovery
 * card) sits behind it.
 *
 * @module location/application/ports/ISourceHealthSink
 */
export class ISourceHealthSink {
  /**
   * @param {{user: string, latestAt?: string|null, gap?: boolean, error?: string}} _report
   *   Either a reading (`latestAt`, `gap`) or a failure to read (`error`).
   * @returns {Promise<void>|void}
   */
  report(_report) { throw new Error('ISourceHealthSink.report must be implemented'); }
}
export default ISourceHealthSink;
