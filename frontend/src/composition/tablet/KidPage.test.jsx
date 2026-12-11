import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../__app_modules/learning/school/browser/today.mjs', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useTodaySections: (id) => (id === 'kid-a'
      ? { loaded: true, failed: false, sections: [
        { subject: 'math', servedToday: true },
        { subject: 'reading', next: { title: 'Chapter 3' } },
      ] }
      : { loaded: true, failed: true, sections: null }),
  };
});

const { default: KidPage } = await import('./KidPage.jsx');

const roster = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ users: [{ id: 'kid-a', name: 'Kid A', group_label: null }] }) });

function at(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/tablet/kid/:userId" element={<KidPage fetchImpl={roster} />} /></Routes>
    </MemoryRouter>,
  );
}

describe("a child's page on the tablet", () => {
  it("shows their name and today's school work, and no chess to play alone", async () => {
    at('/tablet/kid/kid-a');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Kid A' })).toBeTruthy());
    expect(screen.getByText('1 of 2 done today')).toBeTruthy();
    expect(screen.getByText('done today')).toBeTruthy();
    expect(screen.getByText('Chapter 3')).toBeTruthy();
    expect(screen.queryByLabelText('Chess board')).toBeNull();
    expect(screen.queryByText('Your move')).toBeNull();
  });

  it('says so when school work cannot be read, and offers no chess', async () => {
    at('/tablet/kid/kid-b');
    expect(screen.getByText('School work is not available right now.')).toBeTruthy();
    expect(screen.queryByLabelText('Chess board')).toBeNull();
  });
});
