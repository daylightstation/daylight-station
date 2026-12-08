import { IPushDeviceAuth } from '#apps/notification/ports/IPushDeviceAuth.mjs';

/**
 * A `push.hello` speaks for a device with that device's inbox token (the one its
 * build holds, checked as the phone inbox checks it) and names the user the
 * device belongs to (`owner:` of the device in devices.yml). Both must match.
 *
 * Device trust (`deviceProofs`, injected from the device-trust capability) adds
 * the Keystore key: once the device has an active device key, a connection is
 * accepted only after one hello on it carries a proof signed by that key
 * (context `push:hello`, subject the challenge id). A hello without one is
 * refused with a fresh challenge for the listener to send as `push.challenge`;
 * later hellos on the proven connection need no proof. A device with no active
 * key (none enrolled yet, or still pending) is accepted on its token.
 *
 * A press is allowed only with a proof by the device's key; the inbox token alone
 * never approves anything. What the proof covers is the owning handler's
 * requirement when it gives one (an approval: context `approval:decide`, subject
 * the request, the signed decision, and the biometric key on a high tier), else
 * the generic press (context `notification:press`, subject the notification id,
 * decision the action id and reply). Tokens, signatures and nonces are never logged.
 */
export class InboxTokenPushDeviceAuth extends IPushDeviceAuth {
  #checkToken;
  #ownerOf;
  #deviceProofs;
  #logger;
  /** connectionId -> deviceId, for connections that have proven their key. */
  #proven = new Map();

  get kind() { return 'inbox-token+device-key'; }

  /**
   * @param {Object} deps
   * @param {(deviceId:string, token:string)=>(true|string)} [deps.checkToken] - without it every hello is refused
   * @param {(deviceId:string)=>(string|null)} [deps.ownerOf]
   * @param {{hasActiveKey:Function, issueChallenge:Function, verifyProof:Function}} [deps.deviceProofs] -
   *   the device-trust capability's surface. Without it hellos are checked on the token only and every press is refused.
   * @param {Object} [deps.logger]
   */
  constructor({ checkToken = null, ownerOf = null, deviceProofs = null, logger = null } = {}) {
    super();
    this.#checkToken = checkToken;
    this.#ownerOf = ownerOf;
    this.#deviceProofs = deviceProofs;
    this.#logger = logger;
  }

  async allowHello(connectionId, message) {
    const deviceId = typeof message?.deviceId === 'string' ? message.deviceId : '';
    const username = typeof message?.username === 'string' ? message.username : '';
    const reason = this.#refusal(deviceId, username, message?.token);
    if (reason) return this.#refuseHello(connectionId, deviceId, username, reason);
    const proofs = this.#deviceProofs;
    if (!proofs || this.#proven.get(connectionId) === deviceId) return { ok: true };

    const proof = message?.proof && typeof message.proof === 'object' ? message.proof : null;
    if (proof) {
      const verdict = await proofs.verifyProof({
        deviceId, context: 'push:hello', subject: String(proof.nonceId ?? ''), proof, needs: 'device',
      });
      if (verdict?.ok) {
        this.#proven.set(connectionId, deviceId);
        this.#logger?.info?.('notification.android.hello-proven', { connectionId, deviceId, keyId: verdict.actor?.keyId ?? null });
        return { ok: true };
      }
      if (!(await proofs.hasActiveKey(deviceId, 'device'))) return { ok: true };
      return this.#refuseHello(connectionId, deviceId, username, `proof_${String(verdict?.code ?? 'invalid').toLowerCase()}`, this.#challenge(deviceId));
    }
    if (!(await proofs.hasActiveKey(deviceId, 'device'))) return { ok: true };
    return this.#refuseHello(connectionId, deviceId, username, 'proof_required', this.#challenge(deviceId));
  }

  forgetConnection(connectionId) {
    this.#proven.delete(connectionId);
  }

  async allowPress(press, requirement = null) {
    const proofs = this.#deviceProofs;
    const deviceId = typeof press?.deviceId === 'string' ? press.deviceId : '';
    if (!proofs || !deviceId || !press?.proof) return { ok: false, code: 'PROOF_REQUIRED' };
    const verdict = await proofs.verifyProof(requirement
      ? {
        deviceId, context: requirement.context, subject: String(requirement.subject ?? ''),
        decision: requirement.decision ?? {}, proof: press.proof, needs: requirement.needs === 'biometric' ? 'biometric' : 'device',
      }
      : {
        deviceId, context: 'notification:press', subject: String(press.notificationId ?? ''),
        decision: { decision: press.actionId ?? null, message: press.reply ?? null }, proof: press.proof, needs: 'device',
      });
    if (!verdict?.ok) return { ok: false, code: verdict?.code ?? 'PROOF_INVALID' };
    if (press.username && verdict.actor?.userId !== press.username) return { ok: false, code: 'OWNER_MISMATCH' };
    return { ok: true, actor: verdict.actor };
  }

  #challenge(deviceId) {
    try {
      const issued = this.#deviceProofs.issueChallenge({ deviceId, context: 'push:hello' });
      return issued?.ok ? issued.challenge : null;
    } catch {
      return null;
    }
  }

  #refuseHello(connectionId, deviceId, username, reason, challenge = null) {
    this.#logger?.warn?.('notification.android.hello-unauthorized', { connectionId, deviceId, username, reason });
    return challenge ? { ok: false, reason, challenge } : { ok: false, reason };
  }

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
