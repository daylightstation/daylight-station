/**
 * The weekly open-items card: every open loop the owner can act on, and loops retired or let
 * go in the last two weeks, which can be revived. Deterministic; nothing is generated.
 */
import { addDays, daysBetween } from './calendar.mjs';

const MAX_OPEN = 8;
const MAX_RETIRED = 4;
const RETIRED_DAYS = 14;
const shortDate = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const escapeHtml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const short = (text, limit = 26) => text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text;

/** Which loops the card lists, open first by stakes then due date, then recent retirements. */
export function selectCardItems({ objects, today }) {
  const loops = Object.values(objects ?? {}).filter(object => object?.kind === 'loop' && object.ask_policy !== 'never' && object.sensitivity !== 'private');
  const open = loops.filter(object => ['open', 'waiting'].includes(object.status))
    .sort((a, b) => (b.loop?.stakes ?? 1) - (a.loop?.stakes ?? 1) || String(a.loop?.due ?? '9999').localeCompare(String(b.loop?.due ?? '9999')) || a.title.localeCompare(b.title))
    .slice(0, MAX_OPEN);
  const retired = loops.filter(object => ['stale', 'dropped'].includes(object.status) && object.closedOn && daysBetween(object.closedOn, today) <= RETIRED_DAYS)
    .sort((a, b) => b.closedOn.localeCompare(a.closedOn))
    .slice(0, MAX_RETIRED);
  return [...open.map(object => ({ objectId: object.id, section: 'open' })), ...retired.map(object => ({ objectId: object.id, section: 'retired' }))];
}

function detail(object, today) {
  const loop = object.loop ?? {};
  if (object.status === 'dropped') return `let go ${shortDate(object.closedOn)}`;
  if (object.status === 'stale') {
    // The sweep retires a loop either for unanswered asks or for going 60 days past due.
    const lastDay = [loop.due, object.touched].filter(Boolean).sort().at(-1);
    const why = loop.due && lastDay && daysBetween(lastDay, object.closedOn) >= 60 ? 'long past due' : 'unanswered';
    return `retired ${shortDate(object.closedOn)}, ${why}`;
  }
  const parts = [];
  if (loop.kind_of === 'progress') parts.push('ongoing');
  if (loop.due) parts.push(daysBetween(loop.due, today) > 0 ? `was due ${shortDate(loop.due)}` : `due ${shortDate(loop.due)}`);
  const next = [loop.ask?.eligible_from, loop.ask?.deferred_until].filter(Boolean).sort().at(-1);
  if (next && next > today) parts.push(`next check-in ${shortDate(next)}`);
  if (object.status === 'waiting') parts.push('waiting');
  return parts.join(', ');
}

/**
 * The card as HTML with one keyboard row per item. `rows` gives each item's object, its
 * token nonce and, after a tap, the recorded outcome; `encode` builds callback data.
 */
export function cardView({ rows, today, encode }) {
  const open = rows.filter(row => row.section === 'open'), retired = rows.filter(row => row.section === 'retired');
  const line = row => {
    const title = escapeHtml(row.object.title);
    if (row.outcome) return `• <s>${title}</s>: ${escapeHtml(row.outcome)}`;
    const about = detail(row.object, today);
    return `• ${title}` + (about ? ` <i>(${escapeHtml(about)})</i>` : '');
  };
  const html = [
    `<b>Open items (${open.length})</b>`,
    ...(open.length ? open.map(line) : ['Nothing open.']),
    ...(retired.length ? ['', `<b>Recently retired or let go (${retired.length})</b>`, ...retired.map(line)] : []),
    '',
    '<i>Tap to close one, let it go, or bring one back.</i>'
  ].join('\n');
  const choices = rows.map(row => {
    const name = short(row.object.title);
    if (row.outcome) return row.undoable ? [{ text: `Undo: ${name}`, callback_data: encode({ nonce: row.nonce, action: 'undo' }) }] : null;
    if (row.section === 'retired') return [{ text: `↺ Revive: ${name}`, callback_data: encode({ nonce: row.nonce, action: 'revive' }) }];
    return [{ text: `✓ ${name}`, callback_data: encode({ nonce: row.nonce, action: 'yes' }) }, { text: 'Let go', callback_data: encode({ nonce: row.nonce, action: 'drop' }) }];
  }).filter(Boolean);
  return { html, choices };
}

export const CARD_EXPIRY_DAYS = 7;
export const cardExpiry = today => addDays(today, CARD_EXPIRY_DAYS);
