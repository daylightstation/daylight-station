import { IPushDeviceAuth } from '#apps/notification/ports/IPushDeviceAuth.mjs';

/**
 * A `push.hello` speaks for a device with that device's inbox token (the one its
 * build holds, checked as the phone inbox checks it) and names the user the
 * device belongs to (`owner:` of the device in devices.yml). Both must match.
 *
 * The inbox token identifies the device for low-risk calls only: any app on the
 * phone can read it. It never approves anything, so every action press is refused
 * here; a press needs a signature from the device's Keystore key (device trust).
 * The token is never logged.
 */
export class InboxTokenPushDeviceAuth extends IPushDeviceAuth {
  #checkToken;
  #ownerOf;
  #logger;

  get kind() { return 'inbox-token'; }

  /**
   * @param {{checkToken?:(deviceId:string, token:string)=>(true|string), ownerOf?:(deviceId:string)=>(string|null), logger?:Object}} deps
   *   Without checkToken every hello is refused.
   */
  constructor({ checkToken = null, ownerOf = null, logger = null } = {}) {
    super();
    this.#checkToken = checkToken;
    this.#ownerOf = ownerOf;
    this.#logger = logger;
  }

  allowHello(connectionId, message) {
    const deviceId = typeof message?.deviceId === 'string' ? message.deviceId : '';
    const username = typeof message?.username === 'string' ? message.username : '';
    const reason = this.#refusal(deviceId, username, message?.token);
    if (reason) {
      this.#logger?.warn?.('notification.android.hello-unauthorized', { connectionId, deviceId, username, reason });
      return false;
    }
    return true;
  }

  allowPress() { return false; }

  #refusal(deviceId, username, token) {
    if (!deviceId) return 'no_device';
    if (typeof token !== 'string' || !token) return 'no_token';
    let checked;
    try {
      checked = this.#checkToken ? this.#checkToken(deviceId, token) : 'no_token_configured';
    } catch {
      checked = 'token_check_failed';
    }
    if (checked !== true) return typeof checked === 'string' ? checked : 'wrong_token';
    const owner = this.#ownerOf?.(deviceId) || null;
    if (!owner) return 'no_owner';
    return owner === username ? null : 'owner_mismatch';
  }
}
