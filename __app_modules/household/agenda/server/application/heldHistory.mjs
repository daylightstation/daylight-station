/**
 * What the held meetings left behind, read from their frozen list files
 * through `history.yml`:
 *
 *   history.held[date] = { plan_id, rows: { <rowId>: <item uid in that file> } }
 *
 * Works for both list schemas: a migrated v1 plan maps rows to its own item
 * uids; a written v2 list uses the row id as the item uid.
 */

function itemsByUid(plan) {
  const items = new Map();
  for (const section of plan?.list?.sections || []) {
    for (const item of section.items || []) {
      items.set(item.uid, item);
    }
  }
  return items;
}

/** A held file broken by hand reads as an empty meeting rather than stopping the series. */
async function readPlanOrNothing({ store, ids, planId }) {
  try {
    return await store.readPlanFile({ ...ids, planId });
  } catch (error) {
    if (error.code !== 'invalid_document') {
      throw error;
    }
    return null;
  }
}

function playedInput(item) {
  if (!item || item.active === false) {
    return undefined;
  }
  return item.input;
}

/**
 * The held state with one more meeting held after the last: what
 * readHeldState would return once `plan` is in history, without reading it again.
 */
export function withHeldMeeting(state, { date, plan, rows }) {
  const byUid = itemsByUid(plan);
  const items = {};
  for (const [rowId, uid] of Object.entries(rows)) {
    if (byUid.has(uid)) {
      items[rowId] = byUid.get(uid);
    }
  }
  const held = { ...state.held };
  const heldOn = { ...state.heldOn };
  const history = { ...state.history };
  for (const [rowId, item] of Object.entries(items)) {
    const input = playedInput(item);
    if (input === undefined) {
      continue;
    }
    held[rowId] = input;
    heldOn[rowId] = date;
    history[rowId] = [input, ...(history[rowId] || [])];
  }
  const columns = [...state.columns, { date, planId: plan.plan_id, plan, items }];
  return { lastHeldDate: date, columns, held, heldOn, history };
}

/**
 * @returns {Promise<{
 *   lastHeldDate: string|null,
 *   columns: Array<{ date: string, planId: string, plan: object|null, items: Object<string, object> }>,
 *   held: Object<string, string>,      // row id -> input at the last meeting the row played
 *   heldOn: Object<string, string>,    // row id -> the date of that meeting
 *   history: Object<string, string[]>  // row id -> inputs it played, newest first
 * }>}
 */
export async function readHeldState({ store, householdId, seriesId, occurrences = {}, before = null }) {
  const ids = { householdId, seriesId };
  const record = await store.readHistory(ids);
  // A skipped meeting was never played, whatever a file says.
  // `before` limits the state to meetings held before a date.
  const dates = Object.keys(record.held)
    .filter((date) => !occurrences[date]?.skipped)
    .filter((date) => before === null || date < before)
    .sort();
  const columns = [];
  for (const date of dates) {
    const entry = record.held[date];
    const plan = await readPlanOrNothing({ store, ids, planId: entry.plan_id });
    const byUid = itemsByUid(plan);
    const items = {};
    for (const [rowId, uid] of Object.entries(entry.rows || {})) {
      if (byUid.has(uid)) {
        items[rowId] = byUid.get(uid);
      }
    }
    columns.push({ date, planId: entry.plan_id, plan, items });
  }

  const held = {};
  const heldOn = {};
  const history = {};
  for (const column of [...columns].reverse()) {
    for (const [rowId, item] of Object.entries(column.items)) {
      const input = playedInput(item);
      if (input === undefined) {
        continue;
      }
      if (!(rowId in held)) {
        held[rowId] = input;
        heldOn[rowId] = column.date;
      }
      history[rowId] = history[rowId] || [];
      history[rowId].push(input);
    }
  }

  const lastHeldDate = dates.length ? dates[dates.length - 1] : null;
  return { lastHeldDate, columns, held, heldOn, history };
}
