// NewAgendaModal.jsx — "New Agenda": a title and a meeting day. The series it
// creates is planned in the table from the start, with nothing in it yet.
import React, { useState } from 'react';
import { Button, Group, Select, Stack, TextInput } from '@mantine/core';
import { FormDialog } from '../../../../../frontend/src/lib/ui/FormDialog.jsx';
import { WEEKDAYS } from '../../portable/occurrences.mjs';
import { DAY_OPTIONS } from './dayLabels.js';

export default function NewAgendaModal({ opened, onClose, onCreate, now = () => new Date() }) {
  const [title, setTitle] = useState('');
  // The day it is created, until the owner picks another.
  const [day, setDay] = useState(() => WEEKDAYS[now().getDay()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setTitle('');
    setDay(WEEKDAYS[now().getDay()]);
    setError('');
  };
  const close = () => {
    if (saving) {
      return;
    }
    reset();
    onClose();
  };
  const submit = async (event) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    if (!title.trim()) {
      setError('A title is required');
      return;
    }
    setSaving(true);
    try {
      await onCreate({ title: title.trim(), meeting_day: day });
      reset();
    } catch (failure) {
      setError(failure.message || 'Could not create the agenda');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog opened={opened} onClose={close} title="New Agenda" centered>
      <form onSubmit={submit}>
        <Stack>
          <TextInput
            label="Title"
            value={title}
            disabled={saving}
            onChange={(event) => setTitle(event.currentTarget.value)}
            error={error}
            data-autofocus
          />
          <Select
            label="Meeting day"
            data={DAY_OPTIONS}
            value={day}
            onChange={(value) => value && setDay(value)}
            allowDeselect={false}
            disabled={saving}
            comboboxProps={{ withinPortal: false }}
          />
          <Group justify="flex-end">
            <Button variant="subtle" disabled={saving} onClick={close}>Cancel</Button>
            <Button type="submit" loading={saving}>Create</Button>
          </Group>
        </Stack>
      </form>
    </FormDialog>
  );
}
