/**
 * Port: an app that owns some notification actions (DoNow approvals,
 * supervision). It claims action ids by its own prefix and decides the press.
 */
export class INotificationActionHandler {
  /** @param {string} actionId @returns {boolean} */
  matches(actionId) { throw new Error('INotificationActionHandler.matches must be implemented'); }
  /**
   * @param {{notificationId:string, actionId:string, reply:string|null, username:string|null,
   *   decision:Object|null, actor?:{deviceId:string, userId:string|null, keyId:string, biometric:boolean}}} press
   * @returns {Promise<{ok:boolean, code?:string}>}
   */
  async handle(press) { throw new Error('INotificationActionHandler.handle must be implemented'); }

  /**
   * Optional: what a press on this action must prove, when it is more than the
   * generic `notification:press` proof (an approval signs `approval:decide` about
   * its request over the decision, with the biometric key on a high tier).
   * @param {{notificationId:string, actionId:string, reply:string|null, decision:Object|null}} press
   * @returns {Promise<{context:string, subject:string, needs:'device'|'biometric', decision:Object|null}|null>}
   */
  async requiredProof(press) { return null; }
}

export function isNotificationActionHandler(obj) {
  return !!obj && typeof obj.matches === 'function' && typeof obj.handle === 'function';
}
