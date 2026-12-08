/**
 * What an approval card carries for the one device it goes to, so the app can
 * sign a decision and draw the terms sheet (push-standard "Approvals"). Only a
 * `category: approval` notification addressed to one device may carry it; the
 * approvals service builds it with a single-use nonce for that device.
 *
 *   requestId     the request (`apr-` and letters and digits)
 *   tier          low (the device key signs) | high (the biometric key signs)
 *   nonceId, nonce  device trust's challenge for this device and request
 *   requiresUnlock  ask for unlock before signing
 *   defaultTerms  what plain Approve grants
 *   presets       up to three {id, label, terms}
 *   custom        what the terms sheet offers: minutes | until | scope
 *   minutes       {min, max} or null
 *   item          {contentId, label} or null: the one thing the request named
 *   denyMessage   off | optional | required
 *   expiresAt     ISO time
 */
const REQUEST_ID = /^apr-[a-z0-9]{8,32}$/;
const NONCE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const NONCE = /^[A-Za-z0-9_-]{16,128}$/;
const PRESET_ID = /^[a-z0-9][a-z0-9-]{0,15}$/;
const TIERS = ['low', 'high'];
const CUSTOM = ['minutes', 'until', 'scope'];
const DENY = ['off', 'optional', 'required'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const LINE = /^[^\n\r]{1,200}$/;

const isMapping = v => v != null && typeof v === 'object' && !Array.isArray(v);

function terms(value, field) {
  if (!isMapping(value)) throw new Error(`NotificationApprovalPrompt: ${field} must be a mapping`);
  const out = {};
  if (value.minutes != null) {
    if (!Number.isInteger(value.minutes) || value.minutes < 1) throw new Error(`NotificationApprovalPrompt: ${field}.minutes must be a whole number`);
    out.minutes = value.minutes;
  }
  if (value.until != null) {
    if (typeof value.until !== 'string' || !LINE.test(value.until)) throw new Error(`NotificationApprovalPrompt: ${field}.until must be text`);
    out.until = value.until;
  }
  if ((out.minutes == null) === (out.until == null)) throw new Error(`NotificationApprovalPrompt: ${field} needs exactly one of minutes and until`);
  return Object.freeze(out);
}

export class NotificationApprovalPrompt {
  constructor(raw = {}) {
    if (!REQUEST_ID.test(raw.requestId ?? '')) throw new Error('NotificationApprovalPrompt: invalid requestId');
    if (!TIERS.includes(raw.tier)) throw new Error(`NotificationApprovalPrompt: tier must be one of ${TIERS.join(', ')}`);
    if (!NONCE_ID.test(raw.nonceId ?? '') || !NONCE.test(raw.nonce ?? '')) throw new Error('NotificationApprovalPrompt: invalid nonce');
    if (!Array.isArray(raw.presets) || raw.presets.length > 3) throw new Error('NotificationApprovalPrompt: presets must be a list of at most 3');
    if (!Array.isArray(raw.custom) || raw.custom.some(c => !CUSTOM.includes(c))) throw new Error('NotificationApprovalPrompt: invalid custom');
    if (raw.custom.includes('minutes') && !(isMapping(raw.minutes) && Number.isInteger(raw.minutes.min) && Number.isInteger(raw.minutes.max))) {
      throw new Error('NotificationApprovalPrompt: minutes {min, max} is required when custom offers minutes');
    }
    if (raw.item != null && !(isMapping(raw.item) && LINE.test(raw.item.contentId ?? '') && LINE.test(raw.item.label ?? ''))) {
      throw new Error('NotificationApprovalPrompt: item must be {contentId, label}');
    }
    if (!DENY.includes(raw.denyMessage)) throw new Error(`NotificationApprovalPrompt: denyMessage must be one of ${DENY.join(', ')}`);
    if (typeof raw.expiresAt !== 'string' || !ISO.test(raw.expiresAt)) throw new Error('NotificationApprovalPrompt: expiresAt must be an ISO time');
    this.requestId = raw.requestId;
    this.tier = raw.tier;
    this.nonceId = raw.nonceId;
    this.nonce = raw.nonce;
    this.requiresUnlock = raw.requiresUnlock !== false;
    this.defaultTerms = terms(raw.defaultTerms, 'defaultTerms');
    this.presets = Object.freeze(raw.presets.map((p, i) => {
      if (!isMapping(p) || !PRESET_ID.test(p.id ?? '') || typeof p.label !== 'string' || p.label.length < 1 || p.label.length > 40) {
        throw new Error(`NotificationApprovalPrompt: presets[${i}] must be {id, label, terms}`);
      }
      return Object.freeze({ id: p.id, label: p.label, terms: terms(p.terms, `presets[${i}].terms`) });
    }));
    this.custom = Object.freeze([...raw.custom]);
    this.minutes = isMapping(raw.minutes) ? Object.freeze({ min: raw.minutes.min, max: raw.minutes.max }) : null;
    this.item = raw.item ? Object.freeze({ contentId: raw.item.contentId, label: raw.item.label }) : null;
    this.denyMessage = raw.denyMessage;
    this.expiresAt = raw.expiresAt;
    Object.freeze(this);
  }

  /** Null for no prompt. */
  static from(value) {
    if (value == null) return null;
    return value instanceof NotificationApprovalPrompt ? value : new NotificationApprovalPrompt(value);
  }
}
