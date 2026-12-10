import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';

const api = vi.hoisted(() => ({ programs: vi.fn(), assignments: vi.fn(), putAssignments: vi.fn() }));
vi.mock('../learning.mjs', () => ({ pianoLearningApi: api }));

// A claimed teacher, so useTeacherWrite calls straight through.
vi.mock('../../../school/browser/teacher/TeacherProfileContext.jsx', () => ({
  useTeacherProfileOptional: () => ({ currentTeacher: { id: 'teacher_1' } }),
  useTeacherProfile: () => ({ currentTeacher: { id: 'teacher_1', name: 'Teacher One' }, openPicker: vi.fn(), pickerOpen: false }),
}));

import PianoProgramsPanel from './PianoProgramsPanel.jsx';

const PROGRAMS = [
  { id: 'scales', title: 'Scales', subtitle: 'Warm-ups', steps: [{}, {}] },
  { id: 'pieces', title: 'Pieces', subtitle: 'Repertoire', steps: [{}] },
  { id: 'theory', title: 'Theory', steps: [{}, {}, {}] },
];

const ok = (data) => ({ ok: true, status: 200, data });
const panel = () => render(<MantineProvider><PianoProgramsPanel learnerId="kid" learnerName="Test Learner" /></MantineProvider>);

beforeEach(() => {
  api.programs.mockReset().mockResolvedValue(ok({ programs: PROGRAMS }));
  api.assignments.mockReset().mockResolvedValue(ok({ programs: ['scales', 'pieces'], updatedAt: 'v1', assignedBy: 'teacher_1' }));
  api.putAssignments.mockReset().mockResolvedValue(ok({}));
});

describe('PianoProgramsPanel', () => {
  it('edits in a dialog named for the learner, reorders with the arrows, and saves against the opening version', async () => {
    panel();
    const editButton = await screen.findByRole('button', { name: 'Edit piano programs' });
    fireEvent.click(editButton);

    expect(await screen.findByText('Test Learner')).toBeTruthy();
    expect(screen.getByText('1. Scales')).toBeTruthy();
    expect(screen.getByText('2. Pieces')).toBeTruthy();
    expect(screen.getByText('3 steps')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move Scales up' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Move Pieces down' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Move Theory up' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Move Pieces up' }));
    expect(screen.getByText('1. Pieces')).toBeTruthy();
    expect(screen.getByText('2. Scales')).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: /Theory/ }));
    expect(screen.getByText('3. Theory')).toBeTruthy();

    // A reload while the dialog is open must not move the conflict baseline.
    api.assignments.mockResolvedValue(ok({ programs: ['scales'], updatedAt: 'v2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.putAssignments).toHaveBeenCalledTimes(1));
    expect(api.putAssignments).toHaveBeenCalledWith('kid', expect.objectContaining({
      programs: ['pieces', 'scales', 'theory'], assignedBy: 'teacher_1', baseUpdatedAt: 'v1',
    }));
    await waitFor(() => expect(screen.queryByText('1. Pieces')).toBeNull());
  });

  it('a refused save keeps the dialog open and shows the error', async () => {
    api.putAssignments.mockResolvedValue({ ok: false, status: 409, data: { error: 'Someone else changed these programs.' } });
    panel();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit piano programs' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Someone else changed these programs.');
    expect(screen.getByText('1. Scales')).toBeTruthy();
  });
});
