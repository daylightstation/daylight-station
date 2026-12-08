import React from 'react';
import { MantineProvider } from '@mantine/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ListInputCell from './ListInputCell.jsx';

vi.mock('./CapabilityWarning.jsx', () => ({ CapabilityWarning: () => null }));

// Every logged event, with the component of the logger that sent it.
const logged = vi.hoisted(() => []);
vi.mock('../../../../frontend/src/lib/logging/singleton.js', () => {
  const make = (component) => {
    const record = (event, data) => logged.push({ component, event, data });
    return {
      debug: record, info: record, warn: record, error: record, sampled: record,
      child: (fields) => make(fields?.component ?? component),
    };
  };
  return { getChildLogger: () => make(undefined) };
});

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

it('logs a committed input under the row component, as before the cell was extracted', async () => {
  logged.length = 0;
  const { onCommit } = renderCell();
  fireEvent.click(screen.getByText('Item One'));
  const input = searchBox();
  fireEvent.change(input, { target: { value: 'src:item/9' } });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
  });
  expect(onCommit).toHaveBeenCalledWith('src:item/9');
  const change = logged.find((entry) => entry.event === 'input.change');
  expect(change?.component).toBe('ListsItemRow');
});
