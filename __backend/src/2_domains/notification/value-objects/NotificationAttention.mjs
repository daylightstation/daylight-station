/**
 * How hard a notification asks for the person's attention, independent of
 * transport (__docs/reference/notifications/push-standard.md "Attention"):
 *
 *   level       passive (in the tray), heads-up (a card over the screen),
 *               wake (heads-up, and the screen turns on), full-screen (a view
 *               over the lock screen, like an incoming call)
 *   vibration   a pattern from a closed catalog the phone plays itself; none
 *               leaves it to the phone's own settings
 *   sound       default, none or alarm
 *   timeoutSec  how long a full-screen view stays (0: until dismissed)
 *   critical    a device never lowers it for economy, and it vibrates under
 *               Do Not Disturb
 *
 * A device may render less than asked (its own maximum, a revoked grant, Do Not
 * Disturb) and says so in its ack.
 */
export const ATTENTION_LEVELS = Object.freeze(['passive', 'heads-up', 'wake', 'full-screen']);
export const VIBRATIONS = Object.freeze(['none', 'tick', 'double', 'long', 'car-here', 'alarm']);
export const SOUNDS = Object.freeze(['default', 'none', 'alarm']);
const MAX_TIMEOUT_SEC = 3600;

export class NotificationAttention {
  constructor({ level, vibration = 'none', sound = 'default', timeoutSec = 0, critical = false } = {}) {
    if (!ATTENTION_LEVELS.includes(level)) throw new Error(`NotificationAttention: invalid level "${level}". Valid: ${ATTENTION_LEVELS.join(', ')}`);
    if (!VIBRATIONS.includes(vibration)) throw new Error(`NotificationAttention: invalid vibration "${vibration}". Valid: ${VIBRATIONS.join(', ')}`);
    if (!SOUNDS.includes(sound)) throw new Error(`NotificationAttention: invalid sound "${sound}". Valid: ${SOUNDS.join(', ')}`);
    if (!(Number.isInteger(timeoutSec) && timeoutSec >= 0 && timeoutSec <= MAX_TIMEOUT_SEC)) {
      throw new Error(`NotificationAttention: timeoutSec must be a whole number 0-${MAX_TIMEOUT_SEC}`);
    }
    this.level = level;
    this.vibration = vibration;
    this.sound = sound;
    this.timeoutSec = timeoutSec;
    this.critical = !!critical;
    Object.freeze(this);
  }

  /** Wake and full-screen ask for more than a card: a transport that cannot do them shows less. */
  get isLoud() { return this.level === 'wake' || this.level === 'full-screen'; }

  toJSON() {
    return { level: this.level, vibration: this.vibration, sound: this.sound, timeoutSec: this.timeoutSec, critical: this.critical };
  }

  /**
   * The attention a producer gave, or the one its presentation implies: heads-up
   * for high importance, else passive. So a producer that never names attention
   * is shown as it was before attention levels existed.
   */
  static from(value, { importance = 'default' } = {}) {
    if (value instanceof NotificationAttention) return value;
    const implied = importance === 'high' ? 'heads-up' : 'passive';
    if (!value || typeof value !== 'object') return new NotificationAttention({ level: implied });
    return new NotificationAttention({ ...value, level: value.level ?? implied });
  }
}
