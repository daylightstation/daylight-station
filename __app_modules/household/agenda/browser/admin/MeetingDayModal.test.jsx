import React from 'react';
import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MeetingDayModal from './MeetingDayModal.jsx';

// Meets on Mondays; Thu Dec 10 2026, 20:00 in Los Angeles.
const thursdayEvening = () => new Date('2026-12-11T04:00:00Z');
const mondayEvening = () => new Date('2026-12-15T03:00:00Z');
const table = {
  series: {
    series_id: 'weekly',
    title: 'Weekly',
    etag: '"series-1"',
    calendar: { frequency: 'weekly', timezone: 'America/Los_Angeles', meeting_day: 'monday', rollover: '03:00' },
  },
  current: { date: '2026-12-14', heldOn: '2026-12-14', isToday: false },
  program: { occurrences: {} },
};

function renderModal({
  now = thursdayEvening, client = { changeMeetingDay: vi.fn(async () => ({})) }, pendingChanges = false,
} = {}) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(
    <MantineProvider env="test">
      <MeetingDayModal
        opened
        table={table}
        client={client}
        seriesId="weekly"
        onSaved={onSaved}
        onClose={onClose}
        now={now}
        pendingChanges={pendingChanges}
      />
    </MantineProvider>,
  );
  return { client, onSaved, onClose };
}

function dayInput() {
  return screen.getByRole('textbox', { name: 'Meets on' });
}

// The day list opens in a portal beside the modal, which the modal marks aria-hidden.
async function choose(day) {
  fireEvent.click(dayInput());
  fireEvent.click(await screen.findByRole('option', { name: day, hidden: true }));
}

describe('MeetingDayModal', () => {
  it('shows the current day and saves nothing until another day is chosen', () => {
    renderModal();
    expect(dayInput()).toHaveValue('Monday');
    expect(screen.getByText('The series meets on this day now.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('previews where the next meeting lands and sends the change with the series ETag', async () => {
    const { client, onSaved, onClose } = renderModal();
    await choose('Sunday');
    expect(screen.getByTestId('meeting-day-preview')).toHaveTextContent(
      'Dec 14 becomes Sun, Dec 13. Every meeting from Dec 14 on moves 1 day earlier.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(client.changeMeetingDay).toHaveBeenCalledWith('weekly', 'sunday', '"series-1"');
    expect(onClose).toHaveBeenCalled();
  });

  it('says why the server refused', async () => {
    const failure = Object.assign(new Error('Series changed'), { code: 'revision_conflict', status: 409 });
    const client = { changeMeetingDay: vi.fn(async () => { throw failure; }) };
    const { onSaved } = renderModal({ client });
    await choose('Friday');
    expect(screen.getByTestId('meeting-day-preview')).toHaveTextContent(
      'Dec 14 becomes Fri, Dec 11. Every meeting from Dec 14 on moves 3 days earlier.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('changed on another device');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('waits for this tab\'s unsaved changes before saving', async () => {
    renderModal({ pendingChanges: true });
    await choose('Sunday');
    expect(screen.getByText('Waiting for your other changes to save first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('does not offer a change during the meeting', async () => {
    renderModal({ now: mondayEvening });
    await choose('Sunday');
    expect(screen.getByText(/The meeting is tonight/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
