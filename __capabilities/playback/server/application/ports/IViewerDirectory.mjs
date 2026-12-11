/**
 * IViewerDirectory - Port for who is watching: a signed-in or screen-declared
 * participant, else a personal device's owner.
 */
export class IViewerDirectory {
  /**
   * @param {{participantId: string|null, deviceId: string|null}} context
   * @returns {string|null} a household username
   */
  personFor({ participantId, deviceId }) {
    throw new Error('IViewerDirectory.personFor must be implemented');
  }
}

export default IViewerDirectory;
