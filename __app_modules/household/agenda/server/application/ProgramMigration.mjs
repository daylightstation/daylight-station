/**
 * Moves a series from weekly plans (v1) to one program (v2). This module is
 * the dry run: `plan()` reads the series and its plans and returns the
 * documents the move would write, plus a report in household language. It
 * writes nothing.
 *
 * Rules are inferred from the data only: a row whose value is the same in
 * every plan repeats; any other row is picked each time and holds its last
 * value. Nothing here depends on what a row is called or what it plays.
 */
import { WEEKDAYS, addDays, currentOccurrence } from '../../portable/occurrences.mjs';
import { resolveTable } from '../../portable/resolveTable.mjs';
import { validateProgram, validateSeriesV2 } from '../domain/programContract.mjs';
import { buildWrittenPlan, openDates } from './OccurrenceWriter.mjs';

const ROLLOVER = '03:00';
const ITEM_IDENTITY = ['uid', 'title', 'label', 'active'];

function fail(code, message) {
  return Object.assign(new Error(message), { code });
}

function canonical(value) {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return Object.fromEntries(keys.map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function same(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

/** "Sun Nov 29" */
function dateLabel(date) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return format.format(new Date(`${date}T00:00:00Z`)).replace(',', '');
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function flatItems(list) {
  return (list?.sections || []).flatMap((section) => section.items || []);
}

/** A list item's fields other than its identity, name and checkbox. */
function itemFields(item) {
  const fields = { ...item };
  for (const key of ITEM_IDENTITY) {
    delete fields[key];
  }
  return fields;
}

function shownName(item) {
  return item.label || item.title;
}

function personKey(participant) {
  if (participant.person) {
    return `${participant.person.kind}:${participant.person.id}`;
  }
  return `anonymous:${participant.display?.name ?? participant.name ?? ''}`;
}

/** Replace every string and key equal to an old roster id with the new one. */
function remapIds(value, idMap) {
  if (Array.isArray(value)) {
    return value.map((entry) => remapIds(entry, idMap));
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).map(([key, entry]) => [idMap[key] ?? key, remapIds(entry, idMap)]);
    return Object.fromEntries(entries);
  }
  if (typeof value === 'string' && Object.hasOwn(idMap, value)) {
    return idMap[value];
  }
  return value;
}

/** What a screen shows for an item, for comparing a converted meeting with its plan. */
function comparable(item) {
  return { ...itemFields(item), name: shownName(item), active: item.active !== false };
}

function meetingDateOf(plan, meetingDay) {
  const offset = (WEEKDAYS.indexOf(meetingDay) + 6) % 7;
  return addDays(plan.week_of, offset);
}

export class ProgramMigration {
  constructor({ store, clock = () => new Date() }) {
    if (!store) {
      throw new Error('ProgramMigration requires a store');
    }
    this.store = store;
    this.clock = clock;
  }

  async plan({ householdId, seriesId, meetingDay, now = this.clock() }) {
    if (!WEEKDAYS.includes(meetingDay)) {
      throw fail('invalid_request', 'Meeting day must be a day of the week');
    }
    const ids = { householdId, seriesId };
    const seriesFile = await this.store.readSeries(ids);
    if (!seriesFile) {
      throw fail('not_found', 'Series not found');
    }
    const old = seriesFile.document;
    if (old.schema !== 'agenda-series/v1') {
      throw fail('invalid_document', 'This series is not on weekly plans');
    }

    const blockers = [];
    const calendar = {
      frequency: 'weekly',
      timezone: old.calendar.timezone,
      meeting_day: meetingDay,
      rollover: ROLLOVER,
    };
    const currentDate = currentOccurrence({ now, calendar }).date;
    const plans = await this.datedPlans({ ids, meetingDay, blockers });
    const defaults = flatItems(old.defaults.list);
    for (const entry of plans) {
      entry.mapping = this.mapByPosition({ entry, defaults, blockers });
    }

    const firstDate = plans.length ? plans[0].date : currentDate;
    const rows = this.buildRows({ old, defaults, plans, firstDate });
    const people = (old.defaults.participants || []).map((participant) => this.person(participant));
    const program = {
      schema: 'agenda-program/v1',
      household_id: householdId,
      series_id: seriesId,
      revision: 0,
    };
    if (old.defaults.list.metadata) {
      program.metadata = structuredClone(old.defaults.list.metadata);
    }
    program.people = people;
    program.sections = old.defaults.list.sections.map((section) => {
      const result = { uid: section.uid };
      if (section.title) {
        result.title = section.title;
      }
      result.rows = (section.items || []).map((item) => item.uid);
      return result;
    });
    program.rows = rows;
    program.occurrences = {};

    const history = { held: {}, aliases: {} };
    const held = plans.filter((entry) => entry.date < currentDate);
    const upcoming = plans.filter((entry) => entry.date >= currentDate);
    for (const entry of held) {
      history.held[entry.date] = { plan_id: entry.planId, rows: this.uidMap(entry.mapping) };
    }
    const backupDir = `_backups/pre-program-${now.toISOString().slice(0, 10)}`;
    const moves = [];
    for (const entry of upcoming) {
      this.convertUpcoming({ entry, old, program, blockers });
      history.aliases[entry.planId] = entry.date;
      moves.push({ from: `plans/${entry.planId}.yml`, to: `${backupDir}/plans/${entry.planId}.yml` });
    }

    const series = this.seriesV2(old, calendar);
    this.checkDocuments({ series, program, blockers });
    const verify = await this.verify({ series, program, history, held, upcoming, calendar, currentDate });
    blockers.push(...verify.differences);

    const offRows = Object.values(rows).filter((row) => row.off_from).length;
    const onRows = Object.keys(rows).length - offRows;
    const summary = [
      `${plural(onRows, 'row', 'rows')} on, ${offRows} unchecked`,
      `${plural(held.length, 'past meeting', 'past meetings')} kept`,
      `${plural(upcoming.length, 'upcoming meeting', 'upcoming meetings')} converted`,
    ].join('; ');
    const rules = Object.values(rows).map((row) => ({ row: row.title, rule: row.rule.kind }));

    return {
      series,
      program,
      history,
      occurrences: upcoming.map((entry) => entry.date),
      moves,
      report: { summary, rules, blockers, verify },
    };
  }

  /** Published v1 plans with their meeting dates, oldest first; any other plan is reported and left out. */
  async datedPlans({ ids, meetingDay, blockers }) {
    const files = await this.store.listPlanFiles(ids);
    const dated = files
      .filter(({ document }) => document?.schema === 'agenda-plan/v1')
      .map(({ planId, document }) => ({ planId, plan: document, date: meetingDateOf(document, meetingDay) }))
      .sort((left, right) => left.date.localeCompare(right.date));
    const plans = [];
    for (const entry of dated) {
      if (entry.plan.state === 'published') {
        plans.push(entry);
        continue;
      }
      const when = dateLabel(entry.date);
      blockers.push(`${when}: the plan was never published (${entry.plan.state}), so it is left out.`);
    }
    const seen = new Set();
    for (const entry of plans) {
      if (seen.has(entry.date)) {
        blockers.push(`Two weekly plans fall on ${dateLabel(entry.date)}.`);
      }
      seen.add(entry.date);
    }
    return plans;
  }

  /** Each past meeting as history will read it: its plan's item for every row, by uid. */
  verifyHeld({ record, held, result }) {
    for (const entry of held) {
      const when = dateLabel(entry.date);
      result.compared.push(entry.date);
      const kept = record.held[entry.date];
      const items = new Map(flatItems(entry.plan.list).map((item) => [item.uid, item]));
      for (const [rowId, played] of Object.entries(entry.mapping)) {
        const itemUid = kept?.rows[rowId];
        const readBack = itemUid === undefined ? undefined : items.get(itemUid);
        if (!readBack || !same(comparable(readBack), comparable(played))) {
          result.differences.push(`${when}: "${shownName(played)}" would not be kept as played.`);
        }
      }
    }
  }

  /** Row id -> the plan's item, by position, checked by title and label. */
  mapByPosition({ entry, defaults, blockers }) {
    const items = flatItems(entry.plan.list);
    const when = dateLabel(entry.date);
    if (items.length !== defaults.length) {
      blockers.push(`${when} has ${items.length} rows where the usual list has ${defaults.length}.`);
    }
    const mapping = {};
    defaults.forEach((expected, index) => {
      const item = items[index];
      if (!item) {
        return;
      }
      const sameName = item.title === expected.title && (item.label || null) === (expected.label || null);
      if (!sameName) {
        blockers.push(`${when}: row ${index + 1} is "${shownName(item)}" where "${shownName(expected)}" was expected.`);
        return;
      }
      mapping[expected.uid] = item;
    });
    return mapping;
  }

  uidMap(mapping) {
    return Object.fromEntries(Object.entries(mapping).map(([rowId, item]) => [rowId, item.uid]));
  }

  buildRows({ old, defaults, plans, firstDate }) {
    const titleCounts = new Map();
    for (const item of defaults) {
      titleCounts.set(item.title, (titleCounts.get(item.title) || 0) + 1);
    }
    const settings = old.defaults.activity_settings || {};
    const rows = {};
    for (const item of defaults) {
      const rowId = item.uid;
      const row = { title: item.title };
      if (item.label) {
        if (titleCounts.get(item.title) > 1) {
          row.title = item.label;
        } else {
          row.label = item.label;
        }
      }
      row.item = itemFields(item);
      const played = plans.map((entry) => entry.mapping[rowId]).filter(Boolean);
      const inputs = played.map((planItem) => planItem.input);
      const repeats = inputs.every((input) => input === inputs[0]);
      if (repeats) {
        row.rule = { kind: 'repeat' };
        if (inputs.length && inputs[0] !== undefined) {
          row.item.input = inputs[0];
        }
      } else {
        row.rule = { kind: 'pick', when_empty: 'hold' };
        delete row.item.input;
      }
      row.span = { from: firstDate, until: null };
      const neverOn = played.length ? played.every((planItem) => planItem.active === false) : item.active === false;
      if (neverOn) {
        row.off_from = firstDate;
      }
      if (settings[rowId]) {
        row.setup = structuredClone(settings[rowId]);
      }
      rows[rowId] = row;
    }
    return rows;
  }

  person(participant) {
    if (participant.person) {
      return { id: participant.id, person: { kind: participant.person.kind, id: participant.person.id } };
    }
    return { id: participant.id, anonymous: true, name: participant.display?.name || 'Guest' };
  }

  /** Planned cells and one-date checkboxes for an upcoming plan; its people and settings must match. */
  convertUpcoming({ entry, old, program, blockers }) {
    const when = dateLabel(entry.date);
    const defaults = old.defaults.participants || [];
    const byKey = new Map(defaults.map((participant) => [personKey(participant), participant.id]));
    const planPeople = entry.plan.participants || [];
    const idMap = {};
    for (const participant of planPeople) {
      const mapped = byKey.get(personKey(participant));
      if (mapped) {
        idMap[participant.id] = mapped;
      }
    }
    const samePeople = planPeople.length === defaults.length && Object.keys(idMap).length === defaults.length;
    if (!samePeople) {
      blockers.push(`${when}: the people differ from the usual people.`);
    }

    for (const [rowId, planItem] of Object.entries(entry.mapping)) {
      const row = program.rows[rowId];
      this.convertCell({ row, planItem, date: entry.date, when, blockers });
      const planSetup = entry.plan.activity_settings?.[planItem.uid];
      const expected = row.setup;
      const mappedSetup = planSetup ? remapIds(planSetup, idMap) : undefined;
      if (!same(mappedSetup ?? null, expected ?? null)) {
        blockers.push(`${when}: the settings of "${row.title}" differ from the usual settings.`);
      }
    }
  }

  convertCell({ row, planItem, date, when, blockers }) {
    const planned = itemFields(planItem);
    const cell = {};
    for (const key of new Set([...Object.keys(planned), ...Object.keys(row.item)])) {
      if (same(planned[key], row.item[key])) {
        continue;
      }
      if (planned[key] === undefined) {
        blockers.push(`${when}: "${row.title}" leaves out a setting the row has.`);
        continue;
      }
      cell[key] = structuredClone(planned[key]);
    }
    if (Object.keys(cell).length) {
      row.cells = { ...(row.cells || {}), [date]: cell };
    }
    const isOn = planItem.active !== false;
    if (!isOn && !row.off_from) {
      row.off = [...(row.off || []), date];
    }
    if (isOn && row.off_from) {
      row.on = [...(row.on || []), date];
    }
  }

  seriesV2(old, calendar) {
    const series = {
      schema: 'agenda-series/v2',
      household_id: old.household_id,
      series_id: old.series_id,
      revision: old.revision + 1,
      title: old.title,
      status: old.status,
      calendar,
    };
    for (const key of ['created_at', 'updated_at']) {
      if (old[key]) {
        series[key] = old[key];
      }
    }
    return series;
  }

  checkDocuments({ series, program, blockers }) {
    for (const error of validateSeriesV2(series).errors) {
      blockers.push(`The new series settings are not valid (${error.field}).`);
    }
    for (const error of validateProgram(program).errors) {
      blockers.push(`The new program is not valid (${error.field}).`);
    }
  }

  /**
   * Read each past meeting back through history (plan file and row -> item map)
   * and compare it with what was played; then resolve each converted meeting
   * from the new program and compare it with its plan.
   */
  async verify({ series, program, history: record, held, upcoming, calendar, currentDate }) {
    const result = { compared: [], differences: [] };
    this.verifyHeld({ record, held, result });
    if (!upcoming.length || !validateProgram(program).valid) {
      return result;
    }
    const heldValues = {};
    const history = {};
    for (const entry of [...held].reverse()) {
      for (const [rowId, item] of Object.entries(entry.mapping)) {
        if (item.active === false || item.input === undefined) {
          continue;
        }
        if (!(rowId in heldValues)) {
          heldValues[rowId] = item.input;
        }
        history[rowId] = [...(history[rowId] || []), item.input];
      }
    }
    const lastHeldDate = held.length ? held[held.length - 1].date : null;
    const through = upcoming[upcoming.length - 1].date;
    const dates = openDates({ calendar, lastHeldDate, current: currentDate, through });
    const table = resolveTable({ program, dates, held: heldValues, history });
    const directory = { resolve: async () => null };

    for (const entry of upcoming) {
      const when = dateLabel(entry.date);
      result.compared.push(entry.date);
      const column = table.find((candidate) => candidate.date === entry.date);
      const written = await buildWrittenPlan({ series, program, column, previous: null, directory });
      const writtenItems = new Map(flatItems(written.list).map((item) => [item.uid, item]));
      for (const [rowId, planItem] of Object.entries(entry.mapping)) {
        const writtenItem = writtenItems.get(rowId);
        if (!writtenItem || !same(comparable(writtenItem), comparable(planItem))) {
          result.differences.push(`${when}: "${shownName(planItem)}" would not play as planned.`);
        }
      }
    }
    return result;
  }
}
