// MeetingDayModal.jsx — "Meeting day…": move the series to another day of the
// week. Every date from the next meeting on moves with it (the server does
// the move); the modal previews where the next meeting lands.
import React, { useEffect, useMemo, useState } from 'react';
import { Button, Group, Modal, Select, Stack, Text } from '@mantine/core';
import { WEEKDAYS, addDays } from '../../portable/occurrences.mjs';
import { meetingDayChange } from '../../portable/meetingDay.mjs';

const MONTH_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' });

const DAY_OPTIONS = WEEKDAYS.map((day) => ({ value: day, label: day[0].toUpperCase() + day.slice(1) }));

const REFUSALS = {
  meeting_tonight: 'The meeting is tonight. Change the day once it is over.',
  revision_conflict: 'The series changed on another device. Close this and try again.',
};

function asDate(date) {
  return new Date(`${date}T00:00:00Z`);
}

/** "Dec 14 becomes Sun, Dec 13" */
function previewText(from, to) {
  const target = asDate(to);
  return `${MONTH_DAY.format(asDate(from))} becomes ${WEEKDAY.format(target)}, ${MONTH_DAY.format(target)}`;
}

/** What choosing `day` would do now, or null when it cannot be worked out. */
function useChange(table, day, now) {
  return useMemo(() => {
    if (!table || !day) {
      return null;
    }
    try {
      const calendar = table.series.calendar;
      const occurrences = table.program?.occurrences || {};
      return meetingDayChange({ now: now(), calendar, occurrences, meetingDay: day });
    } catch {
      return null;
    }
  }, [table, day, now]);
}

function Preview({ table, change }) {
  if (!change) {
    return null;
  }
  if (change.tonight) {
    return <Text size="sm" c="red">{REFUSALS.meeting_tonight}</Text>;
  }
  if (change.unchanged) {
    return <Text size="sm" c="dimmed">The series meets on this day now.</Text>;
  }
  const next = table.current.date;
  return <Text size="sm" data-testid="meeting-day-preview">{previewText(next, addDays(next, change.shift))}</Text>;
}

export default function MeetingDayModal({
  opened, table, client, seriesId, onSaved, onClose, now = () => new Date(),
}) {
  const currentDay = table?.series.calendar.meeting_day ?? null;
  const [day, setDay] = useState(currentDay);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (opened) {
      setDay(currentDay);
      setError('');
    }
  }, [opened, currentDay]);

  const change = useChange(table, day, now);
  const canSave = Boolean(change) && !change.unchanged && !change.tonight && !saving;

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await client.changeMeetingDay(seriesId, day, table.series.etag);
      onSaved?.();
      onClose();
    } catch (failure) {
      setError(REFUSALS[failure.code] || failure.message || 'Could not change the meeting day');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Meeting day" size="sm">
      <Stack gap="sm">
        <Select
          label="Meets on"
          data={DAY_OPTIONS}
          value={day}
          onChange={(value) => value && setDay(value)}
          allowDeselect={false}
          w={180}
        />
        <Preview table={table} change={change} />
        {error && <Text size="sm" c="red" role="alert">{error}</Text>}
        <Group justify="flex-end" gap="xs">
          <Button variant="subtle" size="xs" onClick={onClose}>Cancel</Button>
          <Button size="xs" onClick={save} disabled={!canSave} loading={saving}>Save</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
