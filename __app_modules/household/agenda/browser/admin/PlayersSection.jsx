// PlayersSection.jsx — who plays an activity and the activity's own settings
// for them: everyone, or a chosen few by portrait, then the activity's
// participant editor. Shared by the planner's parameters modal and the weekly
// editors' activity accordion (ActivitySettings.jsx).
import React, { useEffect, useState } from 'react';
import { Avatar, Checkbox, Group, Radio, Stack, Text } from '@mantine/core';
import { DaylightMediaPath } from '../../../../../frontend/src/lib/api.mjs';

/** The participant selection an activity starts with, from what it supports. */
export function defaultParticipants(descriptor) {
  const everyoneAllowed = !descriptor?.selectorSupport || descriptor.selectorSupport.includes('all');
  return everyoneAllowed ? { mode: 'plan' } : { mode: 'explicit', ids: [] };
}

/** A new setup for an activity whose editor is registered. */
export function newSetup({ action, descriptor, editor }) {
  return {
    schema: 'agenda-activity-setup/v1',
    action,
    participants: defaultParticipants(descriptor),
    consumer: descriptor.consumer,
    settings: editor.defaultSettings(),
  };
}

/** The editor registered for the descriptor's consumer, when its version matches. */
export function editorFor(descriptor, editors) {
  const editor = descriptor && editors?.[descriptor.editorKey];
  if (!editor || !descriptor.consumer) {
    return null;
  }
  const same = editor.consumer.id === descriptor.consumer.id && editor.consumer.version === descriptor.consumer.version;
  return same ? editor : null;
}

/** Whether a saved setup was made for another version of the activity: its players need setting again. */
export function setupOutdated(setup, descriptor) {
  if (!setup || !descriptor?.consumer) {
    return false;
  }
  return setup.consumer.id !== descriptor.consumer.id || setup.consumer.version !== descriptor.consumer.version;
}

function portrait(avatar) {
  if (avatar?.kind !== 'user-avatar') {
    return null;
  }
  return DaylightMediaPath(`/static/img/users/${encodeURIComponent(avatar.userId)}`);
}

function PersonLabel({ person }) {
  return (
    <Group gap={6} wrap="nowrap">
      <Avatar size={22} radius="xl" src={portrait(person.display?.avatar)} alt="" />
      <span>{person.display?.name}</span>
    </Group>
  );
}

/**
 * setup: the activity setup ({participants, settings, …})
 * people: everyone who could play ([{id, display: {name, avatar}}])
 * onChange(setup): the changed setup, saved by the host
 */
export default function PlayersSection({
  setup, people, descriptor, editor, onChange, readOnly = false, everyoneLabel = 'Everyone', name,
}) {
  const [remapError, setRemapError] = useState(null);
  useEffect(() => setRemapError(null), [setup.settings]);
  const update = (changes) => onChange({ ...setup, ...changes });
  const allIds = people.map((person) => person.id);

  const changeSelection = (participants) => {
    const previous = setup.participants.mode === 'plan' ? allIds : setup.participants.ids;
    const next = participants.mode === 'plan' ? allIds : participants.ids;
    const removedIds = previous.filter((id) => !next.includes(id));
    const removed = Object.fromEntries(removedIds.map((id) => [id, null]));
    try {
      let settings = setup.settings;
      if (removedIds.length) {
        settings = editor.remapParticipantKeys({ settings: setup.settings, keyMap: removed });
      }
      setRemapError(null);
      update({ participants, settings });
    } catch (error) {
      setRemapError({ field: error.field || 'settings', message: error.message });
    }
  };

  const everyone = setup.participants.mode === 'plan';
  const byId = new Map(people.map((person) => [person.id, person]));
  const chosen = everyone ? people : setup.participants.ids.map((id) => byId.get(id)).filter(Boolean);
  const selected = chosen.map((person) => ({
    ...person,
    display: person.display || { name: person.person?.id || 'Guest', avatar: null },
  }));
  const supports = (mode) => !descriptor?.selectorSupport || descriptor.selectorSupport.includes(mode);
  const hasRange = Number.isInteger(descriptor?.minParticipants) && Number.isInteger(descriptor?.maxParticipants);
  const toggle = (id, checked) => {
    const ids = checked ? [...setup.participants.ids, id] : setup.participants.ids.filter((other) => other !== id);
    changeSelection({ mode: 'explicit', ids });
  };
  const Panel = editor.Panel;
  const group = `selection-${name}`;

  return (
    <Stack gap={6}>
      {remapError && <Text size="xs" c="red" role="alert">{remapError.field}: {remapError.message}</Text>}
      <Group gap="md" align="center">
        <Radio
          size="xs"
          label={everyoneLabel}
          name={group}
          checked={everyone}
          disabled={readOnly || !supports('all')}
          onChange={() => changeSelection({ mode: 'plan' })}
        />
        <Radio
          size="xs"
          label="Choose participants"
          name={group}
          checked={!everyone}
          disabled={readOnly || !supports('explicit')}
          onChange={() => changeSelection({ mode: 'explicit', ids: [] })}
        />
        {hasRange && (
          <Text size="xs" c="dimmed">Allowed: {descriptor.minParticipants}–{descriptor.maxParticipants}</Text>
        )}
      </Group>
      {!everyone && (
        <Group gap="sm">
          {people.map((person) => (
            <Checkbox
              size="xs"
              key={person.id}
              aria-label={person.display?.name || 'Guest'}
              label={<PersonLabel person={person} />}
              checked={setup.participants.ids.includes(person.id)}
              disabled={readOnly}
              onChange={(event) => toggle(person.id, event.currentTarget.checked)}
            />
          ))}
          <Text size="xs" c="dimmed">Removing someone clears their individual settings.</Text>
        </Group>
      )}
      <Panel
        settings={setup.settings}
        participants={selected}
        readOnly={readOnly}
        onChange={(settings) => update({ settings })}
      />
    </Stack>
  );
}
