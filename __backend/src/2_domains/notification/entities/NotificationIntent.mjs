import { NotificationCategory } from '../value-objects/NotificationCategory.mjs';
import { NotificationUrgency } from '../value-objects/NotificationUrgency.mjs';
import { NotificationAction } from '../value-objects/NotificationAction.mjs';
import { NotificationPresentation } from '../value-objects/NotificationPresentation.mjs';
import { NotificationAttention } from '../value-objects/NotificationAttention.mjs';
import { NotificationView } from '../value-objects/NotificationView.mjs';
import { NotificationApprovalPrompt } from '../value-objects/NotificationApprovalPrompt.mjs';
import { NotificationCar } from '../value-objects/NotificationCar.mjs';

const DEVICE_ID = /^[A-Za-z0-9_.-]{1,64}$/;

export class NotificationIntent {
  constructor({ id = null, title, body, category, urgency, recipient = null, presentation = null, attention = null, view = null, approval = null, car = null, actions = [], metadata = {}, dedupeKey, createdAt } = {}) {
    if (!NotificationCategory.isValid(category)) {
      throw new Error(`Invalid notification category: "${category}". Valid: ${NotificationCategory.values().join(', ')}`);
    }
    if (!NotificationUrgency.isValid(urgency)) {
      throw new Error(`Invalid notification urgency: "${urgency}". Valid: ${NotificationUrgency.values().join(', ')}`);
    }

    this.id = id;
    this.title = title;
    this.body = body;
    this.category = category;
    this.urgency = urgency;
    // recipient.deviceId (optional) sends to that one app device of the user only.
    const deviceId = typeof recipient?.deviceId === 'string' && DEVICE_ID.test(recipient.deviceId) ? recipient.deviceId : null;
    this.recipient = recipient?.username ? { username: recipient.username, ...(deviceId ? { deviceId } : {}) }
      : metadata?.username ? { username: metadata.username } : null;
    this.presentation = presentation ? NotificationPresentation.from(presentation)
      : NotificationPresentation.fromPushData(metadata?.pushData);
    // How hard it asks for attention (absent: what the importance implies), and what
    // a full-screen view shows (absent: the phone draws title, body and actions).
    this.attention = NotificationAttention.from(attention, { importance: this.presentation.importance });
    this.view = NotificationView.from(view);
    // What it does while the phone projects to Android Auto (absent: held until the drive ends).
    this.car = NotificationCar.from(car);
    // An approval card's signing prompt: only on an approval addressed to one device
    // (its nonce is that device's).
    this.approval = NotificationApprovalPrompt.from(approval);
    if (this.approval && (category !== 'approval' || !this.recipient?.deviceId)) {
      throw new Error('NotificationIntent: an approval prompt needs category approval and recipient.deviceId');
    }
    // An action with an id is a push action (NotificationAction). One without is
    // an older in-app action ({label, action, data}) the frontend reads; it stays
    // as given and push adapters skip it.
    this.actions = (actions || []).map(a => (a instanceof NotificationAction || a?.id) ? NotificationAction.from(a) : a);
    this.metadata = metadata;
    this.dedupeKey = dedupeKey;
    this.createdAt = createdAt;
  }

}
