import React from 'react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ListDraftEditor from './ListDraftEditor.jsx';

vi.mock('./CapabilityWarning.jsx', () => ({ CapabilityWarning: () => null }));
vi.mock('./ImagePickerModal.jsx', () => ({ default: () => null }));

const list = {
  sections: [{
    uid: 's1',
    title: 'Rows',
    items: [
      { uid: 'row-a', title: 'Row A', play: { contentId: 'src:item/1' } },
      { uid: 'row-b', title: 'Row B', play: { contentId: 'src:item/2' } },
    ],
  }],
};

const columns = [
  { key: 'd1', label: 'Jan 4' },
  { key: 'd2', label: 'Jan 11', current: true },
];

const titles = { 'src:item/1': 'Item One', 'src:item/2': 'Item Two', 'src:item/3': 'Item Three' };

// Row A holds item 1 in every column; row B holds item 2 then item 3.
function cellFor(item, column) {
  if (item.uid === 'row-a') return { value: 'src:item/1', active: true };
  return { value: column.key === 'd1' ? 'src:item/2' : 'src:item/3', active: true };
}

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = new URL(url, location.origin).pathname;
    const match = path.match(/^\/api\/v1\/info\/src\/(.*)$/);
    if (match) return Response.json({ title: titles[`src:${decodeURIComponent(match[1])}`] || 'Unknown' });
    return Response.json({ items: [] });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderEditor(props = {}) {
  const onEdit = props.onEdit || vi.fn();
  const view = render(
    <MantineProvider env="test">
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ListDraftEditor list={list} {...props} onEdit={onEdit} />
      </MemoryRouter>
    </MantineProvider>,
  );
  return { ...view, onEdit };
}

function cellAt(column, rowIndex) {
  return document.querySelectorAll(`[data-column="${column}"]`)[rowIndex];
}

async function openCell(column, rowIndex) {
  const cell = cellAt(column, rowIndex);
  const card = await waitFor(() => {
    const found = cell.querySelector('.content-display');
    expect(found).not.toBeNull();
    return found;
  });
  fireEvent.click(card);
  return within(cell).findByRole('textbox', { name: 'Search content...' });
}

async function pickInCell(column, rowIndex, value) {
  const input = await openCell(column, rowIndex);
  fireEvent.change(input, { target: { value } });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
  });
}

it('renders one input heading and one cell per column', () => {
  renderEditor({ columns, cellFor });
  const headings = screen.getAllByTestId('column-heading').map((node) => node.textContent);
  expect(headings).toEqual(['Jan 4', 'Jan 11']);
  expect(document.querySelectorAll('[data-column="d2"]').length).toBe(2);
});

it('marks the current column heading', () => {
  renderEditor({ columns, cellFor });
  const [first, second] = screen.getAllByTestId('column-heading');
  expect(first).not.toHaveAttribute('data-current');
  expect(second).toHaveAttribute('data-current');
});

it('shows each cell its own value', async () => {
  renderEditor({ columns, cellFor });
  expect(await within(cellAt('d1', 1)).findByText('Item Two')).toBeInTheDocument();
  expect(await within(cellAt('d2', 1)).findByText('Item Three')).toBeInTheDocument();
});

it('renders a host heading through the header slot', () => {
  const renderColumnHeader = (column) => <span>{`Week of ${column.label}`}</span>;
  renderEditor({ columns, cellFor, renderColumnHeader });
  const headings = screen.getAllByTestId('column-heading').map((node) => node.textContent);
  expect(headings).toEqual(['Week of Jan 4', 'Week of Jan 11']);
});

it('emits a cell edit with its column', async () => {
  const { onEdit } = renderEditor({ columns, cellFor });
  await pickInCell('d2', 0, 'src:item/9');
  expect(onEdit).toHaveBeenCalledWith({
    type: 'update-cell',
    itemUid: 'row-a',
    column: 'd2',
    changes: { input: 'src:item/9' },
  });
});

it('a readOnly column is inert', async () => {
  const held = [{ key: 'd0', label: 'Dec 28', readOnly: true }, ...columns];
  renderEditor({ columns: held, cellFor });
  const cell = cellAt('d0', 0);
  const card = await waitFor(() => {
    const found = cell.querySelector('.content-display');
    expect(found).not.toBeNull();
    return found;
  });
  fireEvent.click(card);
  expect(within(cell).queryByRole('textbox')).toBeNull();
});

it('row-level edits keep their shape in column mode', () => {
  const { onEdit } = renderEditor({ columns, cellFor });
  fireEvent.click(screen.getByRole('button', { name: 'Delete Row A' }));
  expect(onEdit).toHaveBeenCalledWith({ type: 'delete-item', itemUid: 'row-a' });
});

it('renders exactly as before without columns', () => {
  const { container } = renderEditor({});
  expect(container.querySelectorAll('.col-input').length).toBe(3);
  expect(screen.queryAllByTestId('column-heading')).toHaveLength(0);
  expect(container.querySelector('[data-column]')).toBeNull();
});
