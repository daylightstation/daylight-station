/**
 * Who is watching, for playback settings: a participant the request already established
 * (signed-in user or declared screen), else the owner of a personal device in
 * hardware/devices.yml, else no one.
 */
import { IViewerDirectory } from '../../application/ports/IViewerDirectory.mjs';

export class ConfigViewerDirectory extends IViewerDirectory {
  #configService;

  /** @param {{configService: {getDeviceConfig: (deviceId: string) => object|null}}} deps */
  constructor({ configService } = {}) {
    super();
    this.#configService = configService;
  }

  personFor({ participantId = null, deviceId = null } = {}) {
    if (participantId) return participantId;
    if (!deviceId) return null;
    // Requests carry fleet ids (`fleet:phone`); devices.yml keys are bare (`phone:`).
    const id = String(deviceId).replace(/^fleet:/, '');
    return this.#configService?.getDeviceConfig?.(id)?.owner ?? null;
  }
}

export default ConfigViewerDirectory;
