/**
 * IWaypointArchive: the user's saved location waypoints (the lifelog source
 * `location-waypoints`), kept after the store's own history.
 *
 * @module location/application/ports/IWaypointArchive
 */
export class IWaypointArchive {
  /**
   * @param {string} _user
   * @returns {Promise<Array<Object>|null>} saved waypoints; null when none were saved
   */
  async load(_user) { throw new Error('IWaypointArchive.load must be implemented'); }

  /**
   * Replace the saved waypoints. Rejects when they could not be saved.
   * @param {string} _user
   * @param {Array<Object>} _waypoints
   */
  async save(_user, _waypoints) { throw new Error('IWaypointArchive.save must be implemented'); }
}
export default IWaypointArchive;
