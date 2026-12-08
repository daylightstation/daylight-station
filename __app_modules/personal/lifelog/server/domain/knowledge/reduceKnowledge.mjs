/** Applies only quoted proposals. User decisions use a separate explicit entry point. */
import { KNOWLEDGE_SCHEMA, evidenceProblem, proposalProblem, normalizeQuote, newBatch, isPinned } from './contracts.mjs';
import { addDays, localDateFor, resolveDueDate } from './calendar.mjs';
import { DEFER_DAYS } from './questionForms.mjs';

export function reduceKnowledge({ snapshot, proposals, evidence, asOf, timezone, mode = 'commit', allowedImportRefs = [], importJobId }) {
  localDateFor(asOf, timezone);
  if (!['commit','preview','import'].includes(mode)) throw new TypeError('Invalid reduction mode');
  if (mode === 'import' && (typeof importJobId !== 'string' || !importJobId)) throw new TypeError('Import job required');
  const batch = newBatch(mode === 'preview');
  const objects = structuredClone(snapshot.objects ?? {});
  const processed = new Set(snapshot.state?.processedProposalIds ?? []);
  const reviews = structuredClone(snapshot.state?.pendingReviews ?? []);
  const changed = new Map(); const rejected = []; const sources = new Map(); const ambiguous = new Set();
  for (const source of evidence ?? []) {
    if (sources.has(source.ref) && JSON.stringify(sources.get(source.ref)) !== JSON.stringify(source)) ambiguous.add(source.ref);
    else sources.set(source.ref, source);
  }
  const event = (p, type, extra = {}) => batch.events.push({ id: p.id + ':' + type, type, at: asOf, objectId: p.target, proposal: structuredClone(p), ...(mode === 'import' ? { importJobId } : {}), ...extra });
  const queue = (p, reason) => { if (!reviews.some(r => r.id === p.id)) reviews.push({ id: p.id, reason, proposal: structuredClone(p), createdAt: asOf }); event(p, 'proposal.queued', { reason }); };
  for (const p of proposals ?? []) {
    if (processed.has(p?.id)) continue;
    const source = sources.get(p?.evidenceRef); const original = objects[p?.target]; const f = p?.fields ?? {};
    let reason = proposalProblem(p) || (ambiguous.has(p.evidenceRef) ? 'ambiguous_evidence' : evidenceProblem(source, { mode, timezone, asOf, allowedImportRefs }));
    if (!reason && !normalizeQuote(source.content).includes(normalizeQuote(p.quote))) reason = 'quote_not_found';
    if (!reason && ['touch','close_loop','alias_candidate'].includes(p.op) && !original) reason = 'unknown_target';
    if (!reason && original && (source.at < original.created.sourceAt || (p.op === 'close_loop' && source.at <= original.created.sourceAt))) reason = 'predates_loop';
    if (!reason && p.op === 'close_loop' && (original.kind !== 'loop' || isPinned(original, 'status') || isPinned(original, 'loop.answer'))) reason = original.kind !== 'loop' ? 'invalid_target' : 'pinned_field';
    if (!reason && p.op === 'open_loop' && f.dueText && !normalizeQuote(p.quote).includes(normalizeQuote(f.dueText))) reason = 'due_not_grounded';
    if (!reason && f.context && [f.context.purpose, f.context.workDomain, ...(f.context.resourceRefs ?? [])].filter(Boolean).some(value => !normalizeQuote(p.quote).includes(normalizeQuote(value)))) reason = 'context_not_grounded';
    if (!reason && p.op === 'open_loop' && f.due && !normalizeQuote(p.quote).includes(f.due) && (!f.dueText || resolveDueDate({text:f.dueText,entryDate:source.localDate,timezone}) !== f.due)) reason = 'due_not_grounded';
    if (!reason && p.op === 'propose_entity' && original && ((f.role && f.role !== original.role && isPinned(original,'role')) || (!(original.names ?? []).includes(f.name) && isPinned(original,'names')) || isPinned(original,'status'))) reason = 'pinned_field';
    if (!reason && p.op === 'alias_candidate' && original && isPinned(original,'aliases')) reason = 'pinned_field';
    if (!reason && p.op === 'open_loop' && original) reason = 'target_exists';
    if (!reason && p.op === 'open_loop' && (f.links ?? []).some(id => !objects[id])) reason = 'unknown_target';
    if (!reason && p.op === 'propose_entity' && !normalizeQuote(p.quote).includes(normalizeQuote(f.name))) reason = 'name_not_quoted';
    if (!reason && p.op === 'alias_candidate' && (original.kind !== 'person' || !normalizeQuote(p.quote).includes(normalizeQuote(f.alias)))) reason = 'alias_not_quoted';
    if (p?.id) processed.add(p.id);
    if (reason) { rejected.push({ proposalId: p?.id, reason }); event(p ?? {}, 'proposal.rejected', { reason }); continue; }
    if (p.op === 'propose_entity' && original && !(original.names ?? []).includes(f.name)) { queue(p, 'ambiguous_person_name'); continue; }
    const sensitivity = f.sensitivity ?? original?.sensitivity ?? 'normal';
    if (p.op === 'open_loop' && (sensitivity !== 'normal' || (f.links ?? []).some(id => objects[id].sensitivity !== 'normal'))) {
      queue({ ...p, fields: { ...f, ask_policy: 'never' } }, 'sensitive'); continue;
    }
    const ref = { ref: source.ref, date: source.localDate, at: source.at, quote: p.quote, source: 'user' };
    const base = { schema: KNOWLEDGE_SCHEMA, id: p.target, kind: p.target.split('.')[0], title: f.title ?? f.name,
      created: { at: mode === 'import' ? source.at : asOf, sourceAt: source.at, by: mode === 'import' ? 'import@v1' : 'extractor@v1' }, touched: source.localDate, links: f.links ?? [], pinned: mode === 'import' ? ['ask_policy'] : [], user_edits: [], sensitivity,
      ask_policy: sensitivity === 'normal' ? (mode === 'import' ? 'user_initiated' : f.ask_policy ?? 'normal') : 'never', evidence: [] };
    const object = original ? structuredClone(original) : base;
    if (!original && f.context) object.context = structuredClone(f.context);
    if (!object.evidence.some(e => e.ref === ref.ref && normalizeQuote(e.quote) === normalizeQuote(ref.quote))) object.evidence.push(ref);
    object.touched = [object.touched, source.localDate].sort().at(-1);
    if (p.op === 'open_loop') {
      const due = f.due ?? (f.dueText ? resolveDueDate({ text: f.dueText, entryDate: source.localDate, timezone }) : null);
      object.status = f.waiting || (due && due >= localDateFor(asOf, timezone)) ? 'waiting' : 'open';
      object.loop = { kind_of: f.kind_of ?? 'status', due, due_basis: f.dueText ?? f.due ?? null, stakes: f.stakes ?? 1,
        // An unresolved due phrase or an ongoing effort is not asked about the next morning.
        ask: { eligible_from: due ? addDays(due, 1) : addDays(source.localDate, f.dueText || f.kind_of === 'progress' ? 7 : 1), cooldown_days: 7, max_asks: 2 }, answer: null };
      if (f.dueText && !due) queue(p, 'unsupported_due_text');
    } else if (p.op === 'close_loop') {
      object.status = f.status;
      if(!isPinned(object,'closedOn'))object.closedOn=['answered','dropped'].includes(f.status)?(mode === 'import' ? source.localDate : localDateFor(asOf,timezone)):null;
      object.loop.answer = { at: mode === 'import' ? source.at : asOf, by: 'text', result: f.answer && normalizeQuote(p.quote).includes(normalizeQuote(f.answer)) ? f.answer : p.quote, evidence: [ref] };
    } else if (p.op === 'touch' && mode !== 'import' && object.kind === 'loop' && object.status === 'stale' && !isPinned(object, 'status')) {
      object.status = 'open';if(!isPinned(object,'closedOn'))object.closedOn=null;object.loop.ask.reopenedAt = asOf;
    } else if (p.op === 'propose_entity') {
      object.names = [...new Set([...(object.names ?? []), f.name])]; object.aliases ??= [];
      object.status = new Set(object.evidence.filter(e => !e.retracted).map(e => e.date)).size >= 2 ? 'active' : 'candidate';
      if (f.role && normalizeQuote(p.quote).includes(normalizeQuote(f.role))) object.role = f.role;
      if (object.status === 'candidate') queue(p, 'person_confirmation');
    } else if (p.op === 'alias_candidate') {
      const aliases = object.aliases ?? []; const existing = aliases.find(a => a.value === f.alias);
      const dates = [...new Set([...(existing?.dates ?? []), source.localDate])];
      const alias = { value: f.alias, confirmed: existing?.confirmed === true || dates.length >= 2, dates };
      object.aliases = [...aliases.filter(a => a.value !== f.alias), alias];
      if (!alias.confirmed) queue(p, 'alias_confirmation');
    }
    objects[object.id] = object; changed.set(object.id, object); event(p, 'proposal.accepted');
  }
  batch.upserts = [...changed.values()]; batch.statePatch = { processedProposalIds: [...processed], pendingReviews: reviews };
  return { batch, rejected };
}

/**
 * A verified reply written directly to a loop's question message. The owner's own words
 * become evidence; on a progress loop they are the progress note and count as the check-in.
 */
export function applyReplyNote({ object, evidence, receiptId, asOf, cooldownFloor = 3 }) {
  if (typeof receiptId !== 'string' || !receiptId || !Number.isFinite(asOf)) throw new TypeError('Invalid reply note');
  if (object?.kind !== 'loop' || !evidence?.ref || typeof evidence.content !== 'string' || !evidence.content.trim() || !Number.isFinite(evidence.at) || !evidence.localDate) throw new TypeError('Invalid reply note');
  if ((object.evidence ?? []).some(item => item.ref === evidence.ref)) return structuredClone(object);
  const next = structuredClone(object);
  next.evidence.push({ ref: evidence.ref, date: evidence.localDate, at: evidence.at, quote: evidence.content, source: 'user' });
  if (evidence.localDate > next.touched) next.touched = evidence.localDate;
  if (next.loop.kind_of === 'progress') {
    const progress = [...(next.loop.progress ?? [])];
    const today = progress.at(-1)?.on === evidence.localDate ? progress.pop() : { on: evidence.localDate };
    next.loop.progress = [...progress, { ...today, noteRef: evidence.ref }].slice(-20);
    next.loop.ask.skip_count = 0;
    next.loop.ask.eligible_from = addDays(evidence.localDate, Math.max(cooldownFloor, next.loop.ask.cooldown_days ?? 7));
    // A verified reply is an owner decision, like a tap, so it may move pinned ask dates.
    next.user_edits = [...(next.user_edits ?? []), ...loopEdits(object.loop, next.loop, { at: asOf, by: 'reply', receiptId })];
  }
  return next;
}

const readPath = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
function writePath(object, path, value) {
  const keys = path.split('.'), last = keys.pop();
  const parent = keys.reduce((node, key) => node[key] ??= {}, object);
  if (value === null || value === undefined) delete parent[last];else parent[last] = value;
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/**
 * One user_edits entry per loop field a decision changed, so the append-only history grows
 * by what changed rather than by a full copy of the loop each time.
 */
function loopEdits(before, after, meta) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return keys.filter(key => !same(before?.[key], after?.[key])).map(key => {
    const old = before?.[key], now = after?.[key];
    // Lists that only grew (receipts, progress), or grew while a capped window dropped its
    // oldest entries, record just the new items and what was dropped, not two copies.
    if (Array.isArray(old) && Array.isArray(now)) {
      for (let drop = 0; drop < old.length && drop <= 4; drop++) {
        const kept = old.slice(drop);
        if (now.length > kept.length && same(now.slice(0, kept.length), kept)) return { path: 'loop.' + key, op: 'append', length: old.length, ...(drop ? { dropped: structuredClone(old.slice(0, drop)) } : {}), items: structuredClone(now.slice(kept.length)), ...meta };
      }
    }
    return { path: 'loop.' + key, before: structuredClone(old ?? null), after: structuredClone(now ?? null), ...meta };
  });
}
const appended = (value, edit) => {
  const kept = edit.length - (edit.dropped?.length ?? 0);
  return Array.isArray(value) && value.length === kept + edit.items.length && same(value.slice(kept), edit.items);
};
/** A tap can be undone only while what it wrote is still what the object holds. */
export function undoableTap({ object, receiptId }) {
  const edits = (object?.user_edits ?? []).filter(edit => edit.by === 'tap' && edit.receiptId === receiptId);
  return edits.length > 0 && edits.every(edit => edit.op === 'append' ? appended(readPath(object, edit.path), edit) : same(readPath(object, edit.path), edit.after));
}
/** Reverts one tap decision to its recorded before-images; the undo is itself a tap decision. */
export function undoUserReply({ object, receiptId, undoReceiptId, asOf }) {
  if (object?.kind !== 'loop' || typeof receiptId !== 'string' || !receiptId || typeof undoReceiptId !== 'string' || !undoReceiptId) throw new TypeError('Invalid undo');
  if ((object.loop.appliedReceiptIds ?? []).includes(undoReceiptId)) return structuredClone(object);
  const edits = object.user_edits.filter(edit => edit.by === 'tap' && edit.receiptId === receiptId);
  if (!edits.length) throw new TypeError('Nothing to undo');
  if (!undoableTap({ object, receiptId })) throw new TypeError('Changed since the tap');
  const next = structuredClone(object);
  for (const edit of edits) {
    const current = readPath(next, edit.path);
    const before = edit.op === 'append' ? [...structuredClone(edit.dropped ?? []), ...current.slice(0, current.length - edit.items.length)] : structuredClone(edit.before);
    next.user_edits.push(edit.op === 'append' ? { path: edit.path, op: 'truncate', length: edit.length, items: structuredClone(edit.items), ...(edit.dropped ? { restored: structuredClone(edit.dropped) } : {}), at: asOf, by: 'tap', receiptId: undoReceiptId } : { path: edit.path, before: structuredClone(current ?? null), after: before, at: asOf, by: 'tap', receiptId: undoReceiptId });
    writePath(next, edit.path, edit.op === 'append' && !before.length ? null : before);
  }
  next.loop.appliedReceiptIds = [...(next.loop.appliedReceiptIds ?? []), undoReceiptId];
  return next;
}

/**
 * The owner brings back a loop that was retired or let go: open again, asked from tomorrow,
 * with its ignored-ask history reset. A tap decision, so it may change pinned fields.
 */
export function reviveLoop({ object, receiptId, asOf, timezone }) {
  if (object?.kind !== 'loop' || !['stale', 'dropped'].includes(object.status) || typeof receiptId !== 'string' || !receiptId) throw new TypeError('Invalid revive');
  if ((object.loop.appliedReceiptIds ?? []).includes(receiptId)) return structuredClone(object);
  const today = localDateFor(asOf, timezone), next = structuredClone(object);
  next.status = 'open';
  next.closedOn = null;
  if (today > next.touched) next.touched = today;
  next.loop.appliedReceiptIds = [...(next.loop.appliedReceiptIds ?? []), receiptId];
  next.loop.answer = { at: asOf, by: 'tap', result: 'revive', receiptId };
  next.loop.ask = { ...next.loop.ask, reopenedAt: asOf, eligible_from: addDays(today, 1), skip_count: 0 };
  delete next.loop.ask.deferred_until;
  next.user_edits.push({ path: 'status', before: object.status, after: 'open', at: asOf, by: 'tap', receiptId });
  next.user_edits.push({ path: 'closedOn', before: object.closedOn ?? null, after: null, at: asOf, by: 'tap', receiptId });
  next.user_edits.push(...loopEdits(object.loop, next.loop, { at: asOf, by: 'tap', receiptId }));
  return next;
}

/** Authority and delivered-token binding are checked by the application before this pure transition. */
export function applyUserReply({ object, action, receiptId, asOf, timezone }) {
  const today = localDateFor(asOf,timezone);
  if (object?.kind !== 'loop' || !(['yes','not_yet','drop','skip','progress'].includes(action) || Object.hasOwn(DEFER_DAYS, action)) || typeof receiptId !== 'string' || !receiptId) throw new TypeError('Invalid user decision');
  if ((object.loop.appliedReceiptIds ?? []).includes(receiptId)) return structuredClone(object);
  const next = structuredClone(object); const before = next.status;
  next.loop.appliedReceiptIds = [...(next.loop.appliedReceiptIds ?? []),receiptId];
  if (action === 'skip') {
    next.loop.ask.skip_count = (next.loop.ask.skip_count ?? 0) + 1;
    next.loop.ask.deferred_until = addDays(today,3);
    if (next.loop.ask.skip_count >= 2) next.status = 'stale';
  } else if (Object.hasOwn(DEFER_DAYS, action)) {
    // The owner chose when to be asked again; this is an answer, not an ignored ask.
    next.loop.answer = {at:asOf,by:'tap',result:action,receiptId};
    next.loop.ask.deferred_until = addDays(today, DEFER_DAYS[action]);
  } else if (action === 'progress') {
    // Progress keeps an ongoing loop open and asks again after the cooldown.
    next.status = 'open';
    next.loop.answer = {at:asOf,by:'tap',result:action,receiptId};
    next.loop.progress = [...(next.loop.progress ?? []),{on:today,receiptId}].slice(-20);
    next.loop.ask.skip_count = 0;
    next.loop.ask.eligible_from = addDays(today,Math.max(3,next.loop.ask.cooldown_days ?? 7));
  } else {
    next.status = {yes:'answered',not_yet:'waiting',drop:'dropped'}[action];
    next.loop.answer = {at:asOf,by:'tap',result:action,receiptId};
    if (action === 'not_yet') next.loop.ask.eligible_from = addDays(today,Math.max(3,next.loop.ask.cooldown_days ?? 7));
  }
  next.closedOn=['answered','dropped','stale'].includes(next.status)?today:null;
  next.user_edits.push({path:'status',before,after:next.status,at:asOf,by:'tap',receiptId});
  next.user_edits.push(...loopEdits(object.loop,next.loop,{at:asOf,by:'tap',receiptId}));
  if(object.closedOn!==next.closedOn)next.user_edits.push({path:'closedOn',before:object.closedOn??null,after:next.closedOn,at:asOf,by:'tap',receiptId});
  return next;
}
