/**
 * The table resolver: turns a program into one column per meeting date.
 * Pure and portable (server and browser run the same code): no clock, no I/O.
 *
 * resolveTable({ program, dates, held, sequences })
 *   -> [ { date, skipped, heldOn, rows: [ { rowId, state, item, source, flags } ] } ]
 *
 * `dates` are consecutive meeting dates, ascending, starting right after the
 * last held meeting. `held` maps a row id to the input it ended with there.
 * `sequences` maps a row id to the ordered inputs its `next` rule walks.
 * A cell marked `once` plays on its date without moving the row's rule along.
 */
import { rowState, standingPeople } from './presence.mjs';

const CELL_FLAGS = new Set(['once', 'carry']);

/** The list-item fields a cell sets, without its own flags. */
function cellFields(cell) {
  const entries = Object.entries(cell).filter(([key]) => !CELL_FLAGS.has(key));
  return Object.fromEntries(entries);
}

function hasInput(cell) {
  return Boolean(cell) && cell.input !== undefined;
}

/** No automatic value: hold the previous one (flagged) or leave the row off. */
function pickValue({ rule, memory }) {
  if (rule.when_empty === 'off') {
    return { off: true };
  }
  return { input: memory.last, flags: ['not_picked'] };
}

function repeatValue({ row, memory }) {
  const input = memory.carried ?? row.item?.input;
  return { input, flags: [] };
}

/** The entries a rotation walks: its own values, or the standing people through the value template. */
function rotationEntries(rule, people) {
  if (rule.values) {
    return rule.values;
  }
  return people.map((person) => {
    const id = person.person?.id ?? person.id;
    return rule.value.replaceAll('{person.id}', id);
  });
}

/** The entry after the one this row last played; the first when it has played none. */
function rotateValue({ rule, memory, people }) {
  const entries = rotationEntries(rule, people);
  if (!entries.length) {
    return pickValue({ rule: { when_empty: 'hold' }, memory });
  }
  const index = entries.indexOf(memory.last);
  return { input: entries[(index + 1) % entries.length], flags: [] };
}

/**
 * The item after the one this row last played, in the row's ordered sequence.
 * When the sequence runs out (or the last value is not in it), hold the last
 * value and flag the cell so the owner picks what comes next.
 */
function nextValue({ sequence, memory }) {
  if (memory.last === undefined) {
    if (sequence.length) {
      return { input: sequence[0], flags: [] };
    }
    return { input: undefined, flags: ['sequence_finished'] };
  }
  const index = sequence.indexOf(memory.last);
  const hasFollowing = index >= 0 && index + 1 < sequence.length;
  if (hasFollowing) {
    return { input: sequence[index + 1], flags: [] };
  }
  return { input: memory.last, flags: ['sequence_finished'] };
}

/** What the row's rule puts in a cell the owner has not planned. Returns { input, flags } or { off: true }. */
function ruleValue({ row, rowId, memory, people, sequences }) {
  const rule = row.rule || { kind: 'repeat' };
  if (rule.kind === 'repeat') {
    return repeatValue({ row, memory });
  }
  if (rule.kind === 'rotate') {
    return rotateValue({ rule, memory, people });
  }
  if (rule.kind === 'next') {
    return nextValue({ sequence: sequences[rowId] || [], memory });
  }
  return pickValue({ rule, memory });
}

function buildItem(row, cell, input) {
  const item = { ...row.item };
  if (cell) {
    Object.assign(item, cellFields(cell));
  }
  if (input === undefined) {
    delete item.input;
  } else {
    item.input = input;
  }
  return item;
}

/** Resolve one row on one date, and move the row's memory forward when it plays. */
function resolveRow({ row, rowId, date, memory, people, sequences }) {
  const state = rowState(row, date);
  if (state === 'absent') {
    return null;
  }
  const cell = row.cells?.[date];
  if (cell?.carry && hasInput(cell)) {
    memory.carried = cell.input;
  }

  let value;
  let source = 'rule';
  if (hasInput(cell)) {
    value = { input: cell.input, flags: [] };
    source = 'planned';
  } else {
    value = ruleValue({ row, rowId, memory, people, sequences });
  }

  if (value.off) {
    return { rowId, state: 'off', item: { ...row.item }, source, flags: [] };
  }

  const flags = [...value.flags];
  const repeats = value.input !== undefined && value.input === memory.shown;
  if (state === 'on' && repeats) {
    flags.push('repeats_last');
  }
  const item = buildItem(row, cell, value.input);
  if (state === 'on') {
    memory.shown = value.input;
    if (!cell?.once) {
      memory.last = value.input;
    }
  }
  return { rowId, state, item, source, flags };
}

function rowOrder(program) {
  return program.sections.flatMap((section) => section.rows);
}

function startingMemory(order, held) {
  const entries = order.map((rowId) => [rowId, { last: held[rowId], shown: held[rowId] }]);
  return Object.fromEntries(entries);
}

/** One column per date. */
export function resolveTable({ program, dates, held = {}, sequences = {} }) {
  const order = rowOrder(program);
  const people = standingPeople(program);
  const memory = startingMemory(order, held);
  return dates.map((date) => {
    const occurrence = program.occurrences?.[date] || {};
    if (occurrence.skipped) {
      return { date, skipped: true, heldOn: date, rows: [] };
    }
    const rows = [];
    for (const rowId of order) {
      const row = program.rows[rowId];
      const resolved = resolveRow({ row, rowId, date, memory: memory[rowId], people, sequences });
      if (resolved) {
        rows.push(resolved);
      }
    }
    return { date, skipped: false, heldOn: occurrence.held_on || date, rows };
  });
}
