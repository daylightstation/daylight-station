// WhosHereModal.jsx — "Who's here…" for one meeting date: the people here
// that date, each with portrait and name. Someone always here can be away
// that week; someone here for that date only can be taken off it; anyone
// else is found by name and added for that date, or added as a new guest.
import React, { useState } from 'react';
import { Avatar, Button, Combobox, Group, Modal, Stack, Text, TextInput, useCombobox } from '@mantine/core';
import { portrait } from './PlayersSection.jsx';
import { addPersonCommand, addablePeople, peopleOn } from './whosHere.js';

const MATCHES_SHOWN = 8;
const NEW_GUEST = 'new-guest';

function PersonName({ display, dimmed = false }) {
  return (
    <Group gap={8} wrap="nowrap" opacity={dimmed ? 0.45 : 1}>
      <Avatar size={26} radius="xl" src={portrait(display.avatar)} alt="" />
      <Text size="sm" truncate>{display.name}</Text>
    </Group>
  );
}

/** One person on the date's list, with the one change that fits them. */
function PersonLine({ person, onAway, onBack, onRemove }) {
  let action = (
    <Button size="compact-xs" variant="subtle" color="gray" onClick={onRemove}>Not coming</Button>
  );
  if (!person.entry.person) {
    action = null;
  } else if (person.standing) {
    action = person.away
      ? <Button size="compact-xs" variant="subtle" onClick={onBack}>Back this week</Button>
      : <Button size="compact-xs" variant="subtle" color="gray" onClick={onAway}>Away this week</Button>;
  }
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs" data-testid="whos-here-person">
      <PersonName display={person.display} dimmed={person.away} />
      {action}
    </Group>
  );
}

function keyOf(entry) {
  return `${entry.person.kind}:${entry.person.id}`;
}

/**
 * Search the directory by name. With no one by that exact name, the last
 * option adds the typed name as a new guest.
 */
function AddSomeone({ candidates, onAdd, onAddGuest, busy }) {
  const [query, setQuery] = useState('');
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const typed = query.trim();
  const wanted = typed.toLowerCase();
  const matches = candidates
    .filter((entry) => !wanted || (entry.display?.name || '').toLowerCase().includes(wanted))
    .slice(0, MATCHES_SHOWN);
  const exact = candidates.some((entry) => (entry.display?.name || '').toLowerCase() === wanted);
  const offerGuest = Boolean(typed) && !exact;

  const pick = (value) => {
    if (value === NEW_GUEST) {
      onAddGuest(typed);
    } else {
      const entry = candidates.find((candidate) => keyOf(candidate) === value);
      if (entry) {
        onAdd(entry);
      }
    }
    setQuery('');
    combobox.closeDropdown();
  };

  return (
    <Combobox store={combobox} onOptionSubmit={pick} withinPortal={false}>
      <Combobox.Target>
        <TextInput
          size="xs"
          placeholder="Add someone…"
          aria-label="Add someone"
          value={query}
          disabled={busy}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            combobox.openDropdown();
          }}
          onFocus={() => combobox.openDropdown()}
          onBlur={() => combobox.closeDropdown()}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={!matches.length && !offerGuest}>
        <Combobox.Options>
          {matches.map((entry) => (
            <Combobox.Option value={keyOf(entry)} key={keyOf(entry)}>
              <PersonName display={entry.display} />
            </Combobox.Option>
          ))}
          {offerGuest && (
            <Combobox.Option value={NEW_GUEST}>
              <Text size="sm">{`Add "${typed}" as a guest`}</Text>
            </Combobox.Option>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}

/**
 * date / dateLabel: the meeting date and its words ("Tonight", "Thu Dec 10")
 * program: the program as shown; directory: usePeopleDirectory's people
 * onCommands(commands): the changes, sent through the outbox
 * createGuest(name): adds a named guest to the directory, resolving to its entry
 */
export default function WhosHereModal({ date, dateLabel, program, directory, onCommands, createGuest, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const people = peopleOn(program, directory, date);
  const candidates = addablePeople(program, directory, date);

  const setAway = (person, away) => {
    onCommands([{ type: 'set-away', person: person.entry.person, date, away }]);
  };
  const remove = (person) => onCommands([{ type: 'remove-person', person: person.entry.person, date }]);
  const add = (entry) => onCommands([addPersonCommand(program, entry.person, date)]);
  const addGuest = async (name) => {
    setBusy(true);
    setError('');
    try {
      const entry = await createGuest(name);
      add(entry);
    } catch {
      setError(`Couldn't add ${name}. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened onClose={onClose} title={`Who's here · ${dateLabel}`} size={360}>
      <Stack gap={6}>
        {people.map((person) => (
          <PersonLine
            key={person.key}
            person={person}
            onAway={() => setAway(person, true)}
            onBack={() => setAway(person, false)}
            onRemove={() => remove(person)}
          />
        ))}
        {!people.length && <Text size="sm" c="dimmed">No one yet.</Text>}
        <AddSomeone candidates={candidates} onAdd={add} onAddGuest={addGuest} busy={busy} />
        {error && <Text size="xs" c="red" role="alert">{error}</Text>}
      </Stack>
    </Modal>
  );
}
