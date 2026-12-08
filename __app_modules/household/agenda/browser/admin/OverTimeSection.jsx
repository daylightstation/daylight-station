// OverTimeSection.jsx — "Over time" in a row's parameters modal: what a date
// shows when nobody has chosen something for it. Four choices in the
// household's words; the rule names never show.
import React, { useState } from 'react';
import { CloseButton, Group, Radio, SegmentedControl, Stack, Text } from '@mantine/core';
import ListInputCell from '../../../../../__capabilities/content-catalog/browser/admin/ListInputCell.jsx';
import {
  useCatalogContentInfo,
} from '../../../../../__capabilities/content-catalog/browser/admin/catalogContentInfo.js';
import { itemInput } from './tableModel.js';

const CHOICES = [
  { value: 'same', label: 'Same every week' },
  { value: 'turns', label: 'Take turns' },
  { value: 'order', label: 'In order from…' },
  { value: 'choose', label: 'Choose each week' },
];
const CHOICE_OF_KIND = { repeat: 'same', rotate: 'turns', next: 'order', pick: 'choose' };
const PERSON = '{person.id}';
const CANNOT_ORDER = 'This can\'t be played in order.';

/**
 * "app:<id>/{person.id}" for a row that opens an app, else null: only an app
 * takes a person. The app comes from the row's own item or, for a row whose
 * values are chosen week by week, from what it shows now (`shownInput`).
 */
export function peopleTemplate(row, shownInput = '') {
  if (row.rule?.over === 'people' && row.rule.value) {
    return row.rule.value;
  }
  const input = itemInput(row.item) || shownInput || '';
  const match = input.match(/^app:([^/\s]+)/);
  return match ? `app:${match[1]}/${PERSON}` : null;
}

/** One content value, shown as the table shows it and changed with the same picker. */
function Picker({ value, onCommit, emptyLabel, name }) {
  const contentInfo = useCatalogContentInfo(value);
  return (
    <div className="over-time-picker" aria-label={name}>
      <ListInputCell
        value={value}
        action="Play"
        contentInfo={contentInfo}
        onCommit={onCommit}
        onUpdate={() => {}}
        emptyLabel={emptyLabel}
      />
    </div>
  );
}

function TurnsChoice({ row, shownInput, onRule }) {
  const template = peopleTemplate(row, shownInput);
  const overPeople = row.rule?.kind === 'rotate' && row.rule.over === 'people';
  const values = row.rule?.kind === 'rotate' && Array.isArray(row.rule.values) ? row.rule.values : [];
  const [who, setWho] = useState(overPeople ? 'everyone' : 'these');
  const chooseWho = (next) => {
    setWho(next);
    if (next === 'everyone' && template) {
      onRule({ kind: 'rotate', over: 'people', value: template });
    }
  };
  const setValues = (next) => {
    if (next.length) {
      onRule({ kind: 'rotate', values: next });
    }
  };
  return (
    <Stack gap={6}>
      <Group gap="md">
        <Radio
          size="xs"
          label="Everyone in turn"
          checked={who === 'everyone'}
          disabled={!template}
          onChange={() => chooseWho('everyone')}
        />
        <Radio size="xs" label="These, in turn" checked={who === 'these'} onChange={() => chooseWho('these')} />
      </Group>
      {!template && <Text size="xs" c="dimmed">Everyone takes a turn when this opens an app that takes a person.</Text>}
      {who === 'these' && (
        <Stack gap={4}>
          {values.map((value, index) => (
            <Group key={value} gap={4} wrap="nowrap">
              <Picker
                value={value}
                name={`Turn ${index + 1}`}
                onCommit={(next) => setValues(values.map((entry, at) => (at === index ? next : entry)))}
              />
              <CloseButton
                size="sm"
                aria-label={`Remove turn ${index + 1}`}
                onClick={() => setValues(values.filter((_, at) => at !== index))}
              />
            </Group>
          ))}
          <Picker
            value=""
            name="Add a turn"
            emptyLabel="Add one…"
            onCommit={(next) => setValues([...values, next])}
          />
        </Stack>
      )}
    </Stack>
  );
}

function OrderChoice({ row, onRule, checkRule }) {
  const [within, setWithin] = useState(row.rule?.kind === 'next' ? row.rule.within : '');
  const [refused, setRefused] = useState('');
  const choose = async (value) => {
    setWithin(value);
    setRefused('');
    try {
      await checkRule(value);
      onRule({ kind: 'next', within: value });
    } catch (error) {
      setRefused(error.status === 422 ? CANNOT_ORDER : (error.message || CANNOT_ORDER));
    }
  };
  return (
    <Stack gap={4}>
      <Picker value={within} name="Play in order from" emptyLabel="Choose where from…" onCommit={choose} />
      {refused && <Text size="xs" c="red" role="alert">{refused}</Text>}
    </Stack>
  );
}

function ChooseChoice({ row, onRule }) {
  const whenEmpty = row.rule?.kind === 'pick' ? row.rule.when_empty : 'hold';
  const set = (value) => onRule({ kind: 'pick', when_empty: value });
  return (
    <Stack gap={4}>
      <Text size="xs" c="dimmed">When nothing is chosen for a date</Text>
      <Group gap="md">
        <Radio size="xs" label="Use last week's" checked={whenEmpty === 'hold'} onChange={() => set('hold')} />
        <Radio size="xs" label="Leave it off" checked={whenEmpty === 'off'} onChange={() => set('off')} />
      </Group>
    </Stack>
  );
}

/**
 * row: the row's settings ({item, rule, …})
 * onChange({rule}): a new way of filling the row, saved by the host
 * checkRule(within): resolves when the source can be played in order, throws (status 422) when not
 */
export default function OverTimeSection({ row, shownInput, onChange, checkRule }) {
  const [choice, setChoice] = useState(CHOICE_OF_KIND[row.rule?.kind] || 'same');
  const onRule = (rule) => onChange({ rule });
  const pickChoice = (next) => {
    setChoice(next);
    if (next === 'same') {
      onRule({ kind: 'repeat' });
    }
    if (next === 'choose') {
      const whenEmpty = row.rule?.kind === 'pick' ? row.rule.when_empty : 'hold';
      onRule({ kind: 'pick', when_empty: whenEmpty });
    }
  };
  return (
    <Stack gap="xs">
      <SegmentedControl size="xs" value={choice} onChange={pickChoice} data={CHOICES} />
      {choice === 'turns' && <TurnsChoice row={row} shownInput={shownInput} onRule={onRule} />}
      {choice === 'order' && <OrderChoice row={row} onRule={onRule} checkRule={checkRule} />}
      {choice === 'choose' && <ChooseChoice row={row} onRule={onRule} />}
    </Stack>
  );
}
