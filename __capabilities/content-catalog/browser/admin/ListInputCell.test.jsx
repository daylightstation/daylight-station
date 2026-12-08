import React from 'react';
import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ListInputCell from './ListInputCell.jsx';

vi.mock('./CapabilityWarning.jsx', () => ({ CapabilityWarning: () => null }));

const contentInfo = {
  value: 'src:item/1',
  title: 'Item One',
  source: 'src',
  type: null,
  thumbnail: null,
  unresolved: false,
};

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: [] }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderCell(props = {}) {
  const onCommit = vi.fn();
  render(
    <MantineProvider env="test">
      <MemoryRouter>
        <ListInputCell
          value="src:item/1"
          action="Play"
          contentInfo={contentInfo}
          onCommit={onCommit}
          onUpdate={vi.fn()}
          {...props}
        />
      </MemoryRouter>
    </MantineProvider>,
  );
  return { onCommit };
}

const searchBox = () => screen.queryByRole('textbox', { name: 'Search content...' });

it('shows the resolved title of its value', () => {
  renderCell();
  expect(screen.getByText('Item One')).toBeInTheDocument();
  expect(searchBox()).toBeNull();
});

it('opens the search box when clicked', () => {
  renderCell();
  fireEvent.click(screen.getByText('Item One'));
  expect(searchBox()).toBeInTheDocument();
});

it('read only: clicking does nothing', () => {
  renderCell({ readOnly: true });
  fireEvent.click(screen.getByText('Item One'));
  expect(searchBox()).toBeNull();
});
