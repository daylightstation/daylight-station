// useRowSettings.jsx — what the planner adds to each row of the list table:
// the "Over time" and "Players" sections of the parameters modal, and the
// Config column's marks (the row fills itself; its players need setting again).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IconAlertTriangle, IconArrowsShuffle, IconListNumbers } from '@tabler/icons-react';
import OverTimeSection from './OverTimeSection.jsx';
import PlayersSection, { editorFor, newSetup, setupOutdated } from './PlayersSection.jsx';
import { itemActionLabel, itemInput } from './tableModel.js';

const FILLS_ITSELF = {
  rotate: { icon: IconArrowsShuffle, label: 'Takes turns by itself' },
  next: { icon: IconListNumbers, label: 'Goes on in order by itself' },
};

/** The row's target in the authored encoding the launch describer reads. */
function authoredTarget(item) {
  const input = itemInput(item);
  if (!input) {
    return null;
  }
  const action = itemActionLabel(item).toLowerCase();
  const value = action === 'open' ? input.replace(/^app:/, '') : { contentId: input };
  return { action, target: { kind: 'authored-action', value } };
}

/** What each row's activity accepts for players, by row id ({} until known). */
function useDescriptors(client, program) {
  const [descriptors, setDescriptors] = useState({});
  const targets = useMemo(() => {
    if (!program) {
      return [];
    }
    return Object.entries(program.rows)
      .map(([rowId, row]) => ({ rowId, authored: authoredTarget(row.item || {}) }))
      .filter((entry) => entry.authored);
  }, [program]);
  const signature = JSON.stringify(targets);

  useEffect(() => {
    if (!targets.length || typeof client.describe !== 'function') {
      return undefined;
    }
    let current = true;
    const describeOne = async ({ rowId, authored }) => {
      try {
        const { document } = await client.describe(authored.target, authored.action);
        return [rowId, document || null];
      } catch {
        return [rowId, null];
      }
    };
    Promise.all(targets.map(describeOne)).then((entries) => {
      if (current) {
        setDescriptors(Object.fromEntries(entries));
      }
    });
    return () => {
      current = false;
    };
  }, [client, signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return descriptors;
}

/** The household directory: [{person: {kind, id}, display: {name, avatar}}]. */
function useDirectory(client) {
  const [directory, setDirectory] = useState([]);
  useEffect(() => {
    if (typeof client.people !== 'function') {
      return undefined;
    }
    let current = true;
    client.people()
      .then(({ document }) => {
        if (current) {
          setDirectory(document.people || []);
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [client]);
  return directory;
}

function samePerson(a, b) {
  return a?.kind === b?.kind && a?.id === b?.id;
}

/** Whether a program person is here on `date`: always (no dates of their own), or a guest that date. */
function hereOn(person, date) {
  return !person.on || person.on.includes(date);
}

/**
 * The people here on the date being planned, with names and portraits, and
 * the directory's others, who "Add person…" can bring.
 */
function usePeople(client, program, plannedDate) {
  const directory = useDirectory(client);
  return useMemo(() => {
    const here = (program?.people || []).filter((person) => hereOn(person, plannedDate));
    const people = here.map((person) => {
      const known = directory.find((entry) => samePerson(entry.person, person.person));
      const display = known?.display || { name: person.name || 'Guest', avatar: null };
      return { ...person, display };
    });
    const candidates = directory.filter((entry) => {
      return !here.some((person) => samePerson(person.person, entry.person)) && entry.active !== false;
    });
    return { people, candidates };
  }, [program, directory, plannedDate]);
}

/** The id a person has in the program, or a new one for someone new. */
function personId(program, person) {
  const existing = (program?.people || []).find((entry) => samePerson(entry.person, person));
  if (existing) {
    return existing.id;
  }
  return `guest-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * { indicatorsFor, paramSectionsFor } for ListDraftEditor.
 * onRowChange(rowId, changes) saves a row's own settings ({rule} or {setup}).
 * plannedDate / onCommands(commands): "Add person…" brings someone for that date.
 */
export function useRowSettings({ client, seriesId, program, editors, onRowChange, plannedDate, onCommands }) {
  const descriptors = useDescriptors(client, program);
  const { people, candidates } = usePeople(client, program, plannedDate);

  // A guest for the date being planned; chosen players gain them too.
  const addPerson = useCallback((rowId, setup, entry) => {
    const id = personId(program, entry.person);
    const commands = [{ type: 'add-person', id, person: entry.person, date: plannedDate }];
    const chosen = setup.participants.mode === 'explicit' ? setup.participants.ids : null;
    if (chosen && !chosen.includes(id)) {
      const participants = { mode: 'explicit', ids: [...chosen, id] };
      commands.push({ type: 'update-row', row: rowId, changes: { setup: { ...setup, participants } } });
    }
    onCommands?.(commands);
  }, [program, plannedDate, onCommands]);
  const checkRule = useCallback((within) => client.checkRule(seriesId, within), [client, seriesId]);

  const indicatorsFor = useCallback((item) => {
    const row = program?.rows[item.uid];
    if (!row) {
      return [];
    }
    const marks = [];
    const fills = FILLS_ITSELF[row.rule?.kind];
    if (fills) {
      marks.push({ key: 'over-time', ...fills });
    }
    if (setupOutdated(row.setup, descriptors[item.uid])) {
      const label = `${row.label || row.title} needs its players set again`;
      marks.push({ key: 'players', icon: IconAlertTriangle, label });
    }
    return marks;
  }, [program, descriptors]);

  const paramSectionsFor = useCallback((item) => {
    const row = program?.rows[item.uid];
    if (!row) {
      return [];
    }
    const sections = [{
      key: 'over-time',
      title: 'Over time',
      render: () => (
        <OverTimeSection
          row={row}
          checkRule={checkRule}
          onChange={(changes) => onRowChange(item.uid, changes)}
        />
      ),
    }];
    const descriptor = descriptors[item.uid];
    const editor = editorFor(descriptor, editors);
    if (editor) {
      const outdated = setupOutdated(row.setup, descriptor);
      const action = itemActionLabel(row.item || {}).toLowerCase();
      const setup = outdated || !row.setup ? newSetup({ action, descriptor, editor }) : row.setup;
      sections.push({
        key: 'players',
        title: 'Players',
        render: () => (
          <PlayersSection
            setup={setup}
            people={people}
            descriptor={descriptor}
            editor={editor}
            name={item.uid}
            onChange={(next) => onRowChange(item.uid, { setup: next })}
            candidates={candidates}
            onAddPerson={onCommands && plannedDate ? (entry) => addPerson(item.uid, setup, entry) : undefined}
          />
        ),
      });
    }
    return sections;
  }, [program, descriptors, editors, people, candidates, addPerson, checkRule, onRowChange, onCommands, plannedDate]);

  return { indicatorsFor, paramSectionsFor };
}
