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
 * `history` maps a row id to its inputs at the last held meetings, newest
 * first (for `used_recently`). `unplayable` is a Set of inputs that no longer
 * resolve (for `cannot_play`). `heldOn` maps a row id to the held meeting
 * date its `held` input played on, so a turn missed there is still owed.
 * Flags never block anything.
 *
 * A rotation over people passes over a standing person who is away on a
 * date, and gives them the next turn once they are back (a turn they are
 * owed comes before the usual order, and does not move it along).
 */
import { addDays } from './occurrences.mjs';
import { personPresent, rowState, standingPeople } from './presence.mjs';

const CELL_FLAGS = new Set(['once', 'carry']);
const DEFAULT_RECENT = 4;
// A turn owed is made up at the next meeting back; weekly meetings fall within two weeks.
const OWED_LOOKBACK_DAYS = 14;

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

function personTurn(rule, person) {
  const id = person.person?.id ?? person.id;
  return rule.value.replaceAll('{person.id}', id);
}

/**
 * The turns a rotation walks: its own values (always here), or the standing
 * people through the value template, each here or away on `date`.
 */
function rotationTurns(rule, people, date) {
  if (rule.values) {
    return rule.values.map((input) => ({ input, here: true }));
  }
  return people.map((person) => ({ input: personTurn(rule, person), here: personPresent(person, date) }));
}

/**
 * A turn owed to someone back from being away; else the entry after the one
 * this row last played (the first when it has played none), passing over
 * anyone away, who is then owed. Someone owed whose usual turn is next simply
 * takes it. With everyone away the order goes on as usual.
 */
function rotateValue({ rule, memory, people, date }) {
  const turns = rotationTurns(rule, people, date);
  if (!turns.length) {
    return pickValue({ rule: { when_empty: 'hold' }, memory });
  }
  const index = turns.findIndex((turn) => turn.input === memory.last);
  // Someone owed whose usual turn comes next takes it as their usual turn.
  const usual = turns[(index + 1) % turns.length];
  const owed = memory.owed.find((input) => turns.some((turn) => turn.here && turn.input === input));
  if (owed !== undefined && owed !== usual.input) {
    return { input: owed, flags: [], makeup: true };
  }
  const passed = [];
  for (let step = 1; step <= turns.length; step += 1) {
    const turn = turns[(index + step) % turns.length];
    if (turn.here) {
      return { input: turn.input, flags: [], passed };
    }
    passed.push(turn.input);
  }
  return { input: turns[(index + 1) % turns.length].input, flags: [] };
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
function ruleValue({ row, rowId, date, memory, people, sequences }) {
  const rule = row.rule || { kind: 'repeat' };
  if (rule.kind === 'repeat') {
    return repeatValue({ row, memory });
  }
  if (rule.kind === 'rotate') {
    return rotateValue({ rule, memory, people, date });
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

/** A picked value that played within the rule's recent count of meetings. */
function usedRecently({ row, memory, input }) {
  if (row.rule?.kind !== 'pick' || input === undefined) {
    return false;
  }
  const count = row.rule.recent ?? DEFAULT_RECENT;
  return memory.recent.slice(0, count).includes(input);
}

/**
 * The row played `input`: a `once` value, or a turn owed, shows but does not
 * move the rule along. People passed over are owed a turn; one who plays is
 * owed nothing more.
 */
function remember({ memory, input, once, value }) {
  memory.shown = input;
  memory.recent.unshift(input);
  if (!once && !value.makeup) {
    memory.last = input;
  }
  const passed = (value.passed || []).filter((entry) => !memory.owed.includes(entry));
  memory.owed = [...memory.owed, ...passed].filter((entry) => entry !== input);
}

/** Resolve one row on one date, and move the row's memory forward when it plays. */
function resolveRow({ row, rowId, date, memory, people, sequences, unplayable }) {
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
    value = ruleValue({ row, rowId, date, memory, people, sequences });
  }

  if (value.off) {
    return { rowId, state: 'off', item: { ...row.item }, source, flags: [] };
  }

  const flags = [...value.flags];
  const repeats = value.input !== undefined && value.input === memory.shown;
  const repeatsByDesign = (row.rule?.kind ?? 'repeat') === 'repeat';
  if (state === 'on' && repeats && !repeatsByDesign) {
    flags.push('repeats_last');
  }
  if (source === 'planned' && usedRecently({ row, memory, input: value.input })) {
    flags.push('used_recently');
  }
  if (unplayable?.has(value.input)) {
    flags.push('cannot_play');
  }
  const item = buildItem(row, cell, value.input);
  if (state === 'on') {
    remember({ memory, input: value.input, once: cell?.once, value });
  }
  return { rowId, state, item, source, flags };
}

function rowOrder(program) {
  return program.sections.flatMap((section) => section.rows);
}

/** Recent inputs, newest first: the given history, else the last held value. */
function startingRecent(rowId, held, history) {
  if (history[rowId]) {
    return [...history[rowId]];
  }
  if (held[rowId] !== undefined) {
    return [held[rowId]];
  }
  return [];
}

/**
 * Turns still owed after the held meeting a rotation last played on: the
 * people just before the one who played, away that day, back to the one who
 * played the time before.
 */
function owedAtStart({ row, people, last, date, before }) {
  if (row?.rule?.kind !== 'rotate' || row.rule.values || !date || last === undefined) {
    return [];
  }
  const turns = people.map((person) => ({ input: personTurn(row.rule, person), person }));
  const index = turns.findIndex((turn) => turn.input === last);
  if (index < 0) {
    return [];
  }
  const owed = [];
  for (let step = 1; step < turns.length; step += 1) {
    const turn = turns[(index - step + turns.length) % turns.length];
    if (turn.input === before || personPresent(turn.person, date)) {
      break;
    }
    owed.unshift(turn.input);
  }
  return owed;
}

/**
 * Where a rotation over people goes on from: the turn after the last one
 * played, unless that was a turn owed. A turn owed is the person's who was
 * away shortly before and whose place in the order is just before the one
 * played the time before; the order then goes on from the time before.
 * With two people a step back is the usual order, so it never counts.
 */
function turnAtStart({ row, people, last, before, date }) {
  if (row?.rule?.kind !== 'rotate' || row.rule.values || people.length < 3 || before === undefined || !date) {
    return last;
  }
  const index = people.findIndex((person) => personTurn(row.rule, person) === last);
  if (index < 0 || personTurn(row.rule, people[(index + 1) % people.length]) !== before) {
    return last;
  }
  const from = addDays(date, -OWED_LOOKBACK_DAYS);
  const wasAway = (people[index].away || []).some((away) => away >= from && away < date);
  return wasAway ? before : last;
}

function startingMemory({ program, order, held, history, heldOn, people }) {
  const entries = order.map((rowId) => {
    const row = program.rows[rowId];
    const recent = startingRecent(rowId, held, history);
    const owed = owedAtStart({ row, people, last: held[rowId], date: heldOn[rowId], before: recent[1] });
    const last = turnAtStart({ row, people, last: held[rowId], before: recent[1], date: heldOn[rowId] });
    return [rowId, { last, shown: held[rowId], recent, owed }];
  });
  return Object.fromEntries(entries);
}

/** One column per date. */
export function resolveTable({
  program, dates, held = {}, sequences = {}, history = {}, unplayable, heldOn = {},
}) {
  const order = rowOrder(program);
  const people = standingPeople(program);
  const memory = startingMemory({ program, order, held, history, heldOn, people });
  return dates.map((date) => {
    const occurrence = program.occurrences?.[date] || {};
    if (occurrence.skipped) {
      return { date, skipped: true, heldOn: date, rows: [] };
    }
    const rows = [];
    for (const rowId of order) {
      const row = program.rows[rowId];
      const context = { row, rowId, date, memory: memory[rowId], people, sequences, unplayable };
      const resolved = resolveRow(context);
      if (resolved) {
        rows.push(resolved);
      }
    }
    return { date, skipped: false, heldOn: occurrence.held_on || date, rows };
  });
}
