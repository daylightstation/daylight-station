/**
 * The approval card's action ids and tag, shared by the notifier that writes them
 * and the action handler that reads a press. Spec 8.4:
 *
 *   APPROVAL_<requestId>_APPROVE        approve with the default terms
 *   APPROVAL_<requestId>_P_<presetId>   approve with a preset
 *   APPROVAL_<requestId>_TERMS          approve with terms from the terms sheet
 *   APPROVAL_<requestId>_DENY           deny, with an optional message (a reply)
 *
 * A request id has no underscore, so the id splits without ambiguity. The press
 * signs a `approval:decide` statement whose subject is the request id.
 *
 * A deny is a dismissal: it grants nothing, so it needs only the device key (no
 * user presence) on any tier. Approve, a preset and the terms sheet need the
 * type's key: the biometric one on a high tier.
 *
 * @module approvals/domain/ApprovalActions
 */
import { isRequestId } from './ApprovalRequest.mjs';

export const APPROVAL_ACTION_PREFIX = 'APPROVAL_';
export const APPROVAL_PROOF_CONTEXT = 'approval:decide';
const PRESET_ID = /^[a-z0-9][a-z0-9-]{0,15}$/;

/** The card's tag: a second card for the same request replaces the first. */
export function approvalTag(requestId) {
  return `approval-${requestId}`;
}

export function approvalActionId(requestId, via, presetId = null) {
  switch (via) {
    case 'default': return `${APPROVAL_ACTION_PREFIX}${requestId}_APPROVE`;
    case 'preset': return `${APPROVAL_ACTION_PREFIX}${requestId}_P_${presetId}`;
    case 'custom': return `${APPROVAL_ACTION_PREFIX}${requestId}_TERMS`;
    case 'deny': return `${APPROVAL_ACTION_PREFIX}${requestId}_DENY`;
    default: throw new TypeError(`unknown approval action ${via}`);
  }
}

/**
 * @param {string} actionId
 * @returns {{requestId: string, via: 'default'|'preset'|'custom'|'deny', presetId: string|null}|null}
 */
export function parseApprovalAction(actionId) {
  if (typeof actionId !== 'string' || !actionId.startsWith(APPROVAL_ACTION_PREFIX)) return null;
  const rest = actionId.slice(APPROVAL_ACTION_PREFIX.length);
  const cut = rest.indexOf('_');
  if (cut < 0) return null;
  const requestId = rest.slice(0, cut);
  const tail = rest.slice(cut + 1);
  if (!isRequestId(requestId)) return null;
  if (tail === 'APPROVE') return { requestId, via: 'default', presetId: null };
  if (tail === 'TERMS') return { requestId, via: 'custom', presetId: null };
  if (tail === 'DENY') return { requestId, via: 'deny', presetId: null };
  if (tail.startsWith('P_') && PRESET_ID.test(tail.slice(2))) return { requestId, via: 'preset', presetId: tail.slice(2) };
  return null;
}

/**
 * The key a press on this action must be signed with. A deny: the device key,
 * whatever the type. Anything else: the type's strength, or the biometric key
 * when the type is not known (the strictest, so a guess learns nothing).
 *
 * @param {{via: string}} action - from parseApprovalAction
 * @param {{proofStrength: 'device'|'biometric'}|null} type
 * @returns {'device'|'biometric'}
 */
export function proofStrengthFor(action, type) {
  if (action?.via === 'deny') return 'device';
  return type?.proofStrength ?? 'biometric';
}
