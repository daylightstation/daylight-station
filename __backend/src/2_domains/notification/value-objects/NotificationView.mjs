import { findPushTextDefects } from '../push/pushText.mjs';

/**
 * What a full-screen notification shows (__docs/reference/notifications/push-standard.md
 * "The full-screen view"): 1-8 blocks drawn top to bottom by the phone with its own
 * components. A producer describes content; the phone decides how it looks.
 *
 *   title      {text ≤ 80}
 *   body       {text ≤ 600}
 *   image      {url: a backend path}
 *   countdown  {until: a time with its offset, label ≤ 40}
 *   actions    the notification's own actions, as buttons (at most one block)
 *   link       {label ≤ 40, deepLink: an app path}
 *
 * plus an optional view-level `deepLink` (an app path). Every text runs through the
 * push text rules: a view is read on a lock screen like any push.
 */
export const VIEW_BLOCK_TYPES = Object.freeze(['title', 'body', 'image', 'countdown', 'actions', 'link']);
const MAX_BLOCKS = 8;
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const isPath = v => typeof v === 'string' && v.startsWith('/') && !v.startsWith('//');

function text(type, field, value, max) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max) {
    throw new Error(`NotificationView: ${type} ${field} must be 1-${max} characters`);
  }
  const defects = findPushTextDefects(value);
  if (defects.length) throw new Error(`NotificationView: ${type} ${field} has text defects: ${defects.join(', ')}`);
  return value;
}

function block(raw) {
  const type = raw?.type;
  switch (type) {
    case 'title': return { type, text: text('title', 'text', raw.text, 80) };
    case 'body': return { type, text: text('body', 'text', raw.text, 600) };
    case 'image':
      if (!isPath(raw.url)) throw new Error('NotificationView: image url must be a backend path starting with "/"');
      return { type, url: raw.url };
    case 'countdown':
      if (typeof raw.until !== 'string' || !ISO_WITH_OFFSET.test(raw.until) || !Number.isFinite(Date.parse(raw.until))) {
        throw new Error('NotificationView: countdown until must be an ISO time with its offset');
      }
      return { type, until: raw.until, label: raw.label == null ? null : text('countdown', 'label', raw.label, 40) };
    case 'actions': return { type };
    case 'link':
      if (!isPath(raw.deepLink)) throw new Error('NotificationView: link deepLink must be an app path starting with "/"');
      return { type, label: text('link', 'label', raw.label, 40), deepLink: raw.deepLink };
    default:
      throw new Error(`NotificationView: invalid block type "${type}". Valid: ${VIEW_BLOCK_TYPES.join(', ')}`);
  }
}

export class NotificationView {
  constructor({ blocks, deepLink = null } = {}) {
    if (!Array.isArray(blocks) || blocks.length < 1 || blocks.length > MAX_BLOCKS) {
      throw new Error(`NotificationView: a view has 1-${MAX_BLOCKS} blocks`);
    }
    const parsed = blocks.map(b => Object.freeze(block(b)));
    if (parsed.filter(b => b.type === 'actions').length > 1) throw new Error('NotificationView: one actions block at most');
    if (deepLink !== null && !isPath(deepLink)) throw new Error('NotificationView: deepLink must be an app path starting with "/"');
    this.blocks = Object.freeze(parsed);
    this.deepLink = deepLink;
    Object.freeze(this);
  }

  toJSON() {
    return { blocks: this.blocks.map(b => ({ ...b })), deepLink: this.deepLink };
  }

  /** Null for no view. */
  static from(value) {
    if (value == null) return null;
    return value instanceof NotificationView ? value : new NotificationView(value);
  }
}
