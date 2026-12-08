/**
 * Small, pure edits to a program. Every edit the planner makes is one of
 * these commands; the server applies them under the series write lane.
 *
 * applyCommand(program, command, { currentDate })
 *   -> { program, before, after, dates }
 *
 * Never mutates its input. `before` and `after` are restore payloads
 * ({ path, value } for one change, { changes: [...] } for several) that undo
 * and redo the edit. `dates` lists the meeting dates whose columns changed,
 * or null when the edit can change every open date.
 *
 * Throws an Error with `code`: 'held_occurrence' for a date before
 * `currentDate`, 'unknown_row', or 'invalid_command'.
 */
import { rowState } from './presence.mjs';

const ROW_SETTINGS = ['title', 'label', 'item', 'rule', 'setup'];
const DATE_PATTERN = /^\d{4}-\d\d-\d\d$/;

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

function isDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function dayBefore(date) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

/* ---------- paths ---------- */

function clone(value) {
  if (value === undefined) {
    return undefined;
  }
  return structuredClone(value);
}

function readAt(document, path) {
  let node = document;
  for (const key of path) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, key)) {
      return undefined;
    }
    node = node[key];
  }
  return node;
}

/** Write `value` at `path`, creating objects on the way; undefined deletes the key. */
function writeAt(document, path, value) {
  let node = document;
  for (const key of path.slice(0, -1)) {
    if (node[key] === null || typeof node[key] !== 'object') {
      node[key] = {};
    }
    node = node[key];
  }
  const last = path[path.length - 1];
  if (value === undefined) {
    delete node[last];
  } else {
    node[last] = clone(value);
  }
}

/**
 * The shortest prefix of `path` that holds the change: if part of the path
 * does not exist yet, restoring 'nothing' there removes everything the edit
 * created beneath it.
 */
function changePath(document, path) {
  let node = document;
  for (let depth = 0; depth < path.length; depth += 1) {
    const key = path[depth];
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, key)) {
      return path.slice(0, depth + 1);
    }
    node = node[key];
  }
  return path;
}

function restorePayload(document, paths) {
  const changes = paths.map((path) => ({ path, value: clone(readAt(document, path)) }));
  if (changes.length === 1) {
    return changes[0];
  }
  return { changes };
}

/* ---------- checks ---------- */

function requireDate(date, field = 'date') {
  if (!isDate(date)) {
    fail('invalid_command', `${field} must be a meeting date`);
  }
}

function requireOpenDate(date, currentDate) {
  requireDate(date);
  if (currentDate && date < currentDate) {
    fail('held_occurrence', 'That meeting has already happened');
  }
}

function requireRow(program, rowId) {
  if (typeof rowId !== 'string' || !Object.hasOwn(program.rows, rowId)) {
    fail('unknown_row', 'No such row');
  }
  return program.rows[rowId];
}

function requireCellValue(value) {
  if (!isObject(value) || Object.hasOwn(value, 'uid')) {
    fail('invalid_command', 'A cell value must be an object of list-item fields');
  }
}

function requireSection(program, sectionUid) {
  const section = program.sections.find((entry) => entry.uid === sectionUid);
  if (!section) {
    fail('invalid_command', 'No such section');
  }
  return section;
}

function sectionIndexOf(program, rowId) {
  return program.sections.findIndex((section) => section.rows.includes(rowId));
}

function sectionRowsPath(program, sectionUid) {
  const index = program.sections.findIndex((section) => section.uid === sectionUid);
  return ['sections', index, 'rows'];
}

/* ---------- affected dates ---------- */

function cellCanCarry(row, cell) {
  return row.rule?.kind !== 'repeat' || Boolean(cell?.carry);
}

/** A cell edit on a repeat row without carry changes its own date only. */
function cellDates(row, date, ...cells) {
  if (cells.some((cell) => cellCanCarry(row, cell))) {
    return null;
  }
  return [date];
}

/* ---------- presence lists ---------- */

function withoutDate(list, date) {
  return (list || []).filter((entry) => entry !== date);
}

function withDate(list, date) {
  return [...(list || []), date].sort();
}

function setList(row, key, list) {
  if (list.length) {
    row[key] = list;
  } else {
    delete row[key];
  }
}

/* ---------- occurrences ---------- */

function setOccurrenceField(program, date, key, value) {
  program.occurrences = program.occurrences || {};
  const entry = { ...(program.occurrences[date] || {}) };
  if (value === undefined) {
    delete entry[key];
  } else {
    entry[key] = value;
  }
  if (Object.keys(entry).length) {
    program.occurrences[date] = entry;
  } else {
    delete program.occurrences[date];
  }
}

/* ---------- handlers ----------
 * Each handler checks its command against `program` (a clone, not yet
 * changed) and returns { paths, apply, dates }: the paths the edit touches,
 * a function that makes the edit on the clone, and the affected dates.
 */

const handlers = {
  'set-cell'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    const row = requireRow(program, command.row);
    requireCellValue(command.value);
    const previous = row.cells?.[command.date];
    const next = { ...(previous || {}), ...command.value };
    const path = ['rows', command.row, 'cells', command.date];
    const apply = () => writeAt(program, path, next);
    return { paths: [path], apply, dates: cellDates(row, command.date, previous, next) };
  },

  'clear-cell'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    const row = requireRow(program, command.row);
    const previous = row.cells?.[command.date];
    const path = ['rows', command.row, 'cells', command.date];
    const apply = () => writeAt(program, path, undefined);
    return { paths: [path], apply, dates: cellDates(row, command.date, previous) };
  },

  'set-cell-on'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    const row = requireRow(program, command.row);
    if (typeof command.on !== 'boolean') {
      fail('invalid_command', 'on must be true or false');
    }
    const apply = () => {
      const target = program.rows[command.row];
      if (command.on) {
        setList(target, 'off', withoutDate(target.off, command.date));
        if (rowState(target, command.date) !== 'on') {
          setList(target, 'on', withDate(target.on, command.date));
        }
      } else {
        setList(target, 'on', withoutDate(target.on, command.date));
        if (rowState(target, command.date) === 'on') {
          setList(target, 'off', withDate(target.off, command.date));
        }
      }
    };
    const paths = [['rows', command.row, 'off'], ['rows', command.row, 'on']];
    const dates = row.rule?.kind === 'repeat' ? [command.date] : null;
    return { paths, apply, dates };
  },

  'set-row-on'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    requireRow(program, command.row);
    if (typeof command.on !== 'boolean') {
      fail('invalid_command', 'on must be true or false');
    }
    const path = ['rows', command.row, 'off_from'];
    const value = command.on ? undefined : command.date;
    return { paths: [path], apply: () => writeAt(program, path, value), dates: null };
  },

  'add-row'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    const rowId = command.rowId;
    if (typeof rowId !== 'string' || !rowId || Object.hasOwn(program.rows, rowId)) {
      fail('invalid_command', 'A new row needs an unused id');
    }
    if (!isObject(command.row) || Object.hasOwn(command.row, 'uid')) {
      fail('invalid_command', 'A new row needs its settings');
    }
    const section = requireSection(program, command.section);
    if (command.before !== undefined && !section.rows.includes(command.before)) {
      fail('invalid_command', 'The row to insert before is not in that section');
    }
    const row = {
      ...command.row,
      item: command.row.item || {},
      rule: command.row.rule || { kind: 'repeat' },
    };
    delete row.span;
    delete row.on;
    if (command.once) {
      row.on = [command.date];
    } else {
      row.span = { from: command.date, until: null };
    }
    const apply = () => {
      program.rows[rowId] = row;
      const position = command.before === undefined ? section.rows.length : section.rows.indexOf(command.before);
      section.rows.splice(position, 0, rowId);
    };
    return { paths: [['rows', rowId], sectionRowsPath(program, command.section)], apply, dates: null };
  },

  'delete-row'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    const row = requireRow(program, command.row);
    const sectionIndex = sectionIndexOf(program, command.row);
    const spanStartedBefore = Boolean(row.span) && row.span.from < command.date;
    const playedBefore = spanStartedBefore || (row.on || []).some((date) => date < command.date);
    const apply = () => {
      if (!playedBefore) {
        delete program.rows[command.row];
        const rows = program.sections[sectionIndex].rows;
        rows.splice(rows.indexOf(command.row), 1);
        return;
      }
      const target = program.rows[command.row];
      if (target.span) {
        target.span = { ...target.span, until: dayBefore(command.date) };
      }
      setList(target, 'on', (target.on || []).filter((date) => date < command.date));
    };
    return { paths: [['rows', command.row], ['sections', sectionIndex, 'rows']], apply, dates: null };
  },

  'update-row'({ program, command }) {
    requireRow(program, command.row);
    if (!isObject(command.changes) || !Object.keys(command.changes).length) {
      fail('invalid_command', 'Nothing to change');
    }
    const keys = Object.keys(command.changes);
    if (keys.some((key) => !ROW_SETTINGS.includes(key))) {
      fail('invalid_command', 'Only a row\'s own settings can be changed here');
    }
    const paths = keys.map((key) => ['rows', command.row, key]);
    const apply = () => {
      for (const key of keys) {
        const value = command.changes[key];
        writeAt(program, ['rows', command.row, key], value === null ? undefined : value);
      }
    };
    return { paths, apply, dates: null };
  },

  'move-row'({ program, command }) {
    requireRow(program, command.row);
    const target = requireSection(program, command.section);
    if (command.before !== undefined) {
      if (command.before === command.row || !target.rows.includes(command.before)) {
        fail('invalid_command', 'The row to move before is not in that section');
      }
    }
    const fromIndex = sectionIndexOf(program, command.row);
    const toPath = sectionRowsPath(program, command.section);
    const paths = [['sections', fromIndex, 'rows']];
    if (toPath[1] !== fromIndex) {
      paths.push(toPath);
    }
    const apply = () => {
      const from = program.sections[fromIndex].rows;
      from.splice(from.indexOf(command.row), 1);
      const position = command.before === undefined ? target.rows.length : target.rows.indexOf(command.before);
      target.rows.splice(position, 0, command.row);
    };
    return { paths, apply, dates: null };
  },

  'swap-cells'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    const first = requireRow(program, command.first);
    const second = requireRow(program, command.second);
    if (command.first === command.second) {
      fail('invalid_command', 'Swap needs two rows');
    }
    let firstValue = second.cells?.[command.date];
    let secondValue = first.cells?.[command.date];
    if (command.values !== undefined) {
      firstValue = command.values?.[command.first];
      secondValue = command.values?.[command.second];
      requireCellValue(firstValue);
      requireCellValue(secondValue);
    }
    const firstPath = ['rows', command.first, 'cells', command.date];
    const secondPath = ['rows', command.second, 'cells', command.date];
    const apply = () => {
      writeAt(program, firstPath, firstValue);
      writeAt(program, secondPath, secondValue);
    };
    const firstDates = cellDates(first, command.date, firstValue, secondValue);
    const secondDates = cellDates(second, command.date, firstValue, secondValue);
    const dates = firstDates && secondDates ? [command.date] : null;
    return { paths: [firstPath, secondPath], apply, dates };
  },

  'skip-occurrence'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    if (typeof command.skipped !== 'boolean') {
      fail('invalid_command', 'skipped must be true or false');
    }
    const value = command.skipped ? true : undefined;
    const apply = () => setOccurrenceField(program, command.date, 'skipped', value);
    return { paths: [['occurrences', command.date]], apply, dates: null };
  },

  'move-occurrence'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    if (command.held_on !== null && command.held_on !== undefined) {
      requireDate(command.held_on, 'held_on');
    }
    const value = command.held_on || undefined;
    const apply = () => setOccurrenceField(program, command.date, 'held_on', value);
    return { paths: [['occurrences', command.date]], apply, dates: [command.date] };
  },

  'set-note'({ program, command, currentDate }) {
    requireOpenDate(command.date, currentDate);
    if (command.note !== null && command.note !== undefined && typeof command.note !== 'string') {
      fail('invalid_command', 'A note is text');
    }
    const value = command.note ? command.note : undefined;
    const apply = () => setOccurrenceField(program, command.date, 'note', value);
    return { paths: [['occurrences', command.date]], apply, dates: [command.date] };
  },

  restore({ program, command, currentDate }) {
    const changes = command.changes || [{ path: command.path, value: command.value }];
    for (const change of changes) {
      if (!Array.isArray(change.path) || !change.path.length) {
        fail('invalid_command', 'Restore needs a path');
      }
      for (const key of change.path) {
        if (isDate(key)) {
          requireOpenDate(key, currentDate);
        }
      }
    }
    const apply = () => {
      for (const change of changes) {
        writeAt(program, change.path, change.value);
      }
    };
    return { paths: changes.map((change) => change.path), apply, dates: null };
  },
};

export const COMMAND_TYPES = Object.keys(handlers);

export function applyCommand(program, command, { currentDate } = {}) {
  const handler = handlers[command?.type];
  if (!handler) {
    fail('invalid_command', 'Unknown command');
  }
  const next = structuredClone(program);
  const plan = handler({ program: next, command, currentDate });
  const paths = plan.paths.map((path) => changePath(program, path));
  const before = restorePayload(program, paths);
  plan.apply();
  const after = restorePayload(next, paths);
  return { program: next, before, after, dates: plan.dates };
}
