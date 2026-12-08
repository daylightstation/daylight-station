import React from 'react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ListDraftEditor from './ListDraftEditor.jsx';
import { clearCache } from '../lib/siblingsCache.js';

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
  vi.unstubAllGlobals();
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
  return searchInputIn(cell);
}

// The open cell's search input (its role becomes "combobox" once it lists results).
function searchInputIn(cell) {
  return waitFor(() => {
    const input = cell.querySelector('input[aria-label="Search content..."]');
    expect(input).not.toBeNull();
    return input;
  });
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

describe('cells across dates', () => {
  it('a cell checkbox turns the row on or off for that date only', () => {
    const { onEdit } = renderEditor({ columns, cellFor });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Row A on Jan 11' }));
    expect(onEdit).toHaveBeenCalledWith({
      type: 'update-cell',
      itemUid: 'row-a',
      column: 'd2',
      changes: { active: false },
    });
  });

  it('the row checkbox still emits a row toggle', () => {
    const { onEdit } = renderEditor({ columns, cellFor });
    const row = screen.getByTestId('item-row-0-0');
    fireEvent.click(row.querySelector('.col-active input[type="checkbox"]'));
    expect(onEdit).toHaveBeenCalledWith({ type: 'update-item', itemUid: 'row-a', changes: { active: false } });
  });

  it('a cell the row filled itself is shown with less emphasis', async () => {
    const filled = (item, column) => ({ ...cellFor(item, column), filledByRow: column.key === 'd2' });
    renderEditor({ columns, cellFor: filled });
    await within(cellAt('d2', 1)).findByText('Item Three');
    expect(cellAt('d2', 1).querySelector('.content-value--muted')).not.toBeNull();
    expect(cellAt('d1', 1).querySelector('.content-value--muted')).toBeNull();
  });

  it('a cell shows the mark text its host gives it', async () => {
    const marked = (item, column) => ({
      ...cellFor(item, column),
      marks: item.uid === 'row-a' && column.key === 'd2' ? [{ key: 'repeat', text: 'Host wording' }] : [],
    });
    renderEditor({ columns, cellFor: marked });
    expect(await within(cellAt('d2', 0)).findByLabelText('Host wording')).toBeInTheDocument();
    expect(within(cellAt('d1', 0)).queryByLabelText('Host wording')).toBeNull();
  });

  it('a mark without host text shows nothing', async () => {
    const bare = (item, column) => ({ ...cellFor(item, column), marks: [{ key: 'repeat' }] });
    renderEditor({ columns, cellFor: bare });
    await within(cellAt('d2', 0)).findByText('Item One');
    expect(cellAt('d2', 0).querySelector('.cell-flag')).toBeNull();
  });

  it('an empty cell offers a choice', () => {
    renderEditor({ columns, cellFor: () => ({ value: '' }) });
    expect(within(cellAt('d1', 0)).getByText('Choose…')).toBeInTheDocument();
  });

  it('Tab opens the next date on the same row, Shift+Tab the previous', async () => {
    renderEditor({ columns, cellFor });
    const first = await openCell('d1', 0);
    fireEvent.keyDown(first, { key: 'Tab', code: 'Tab' });
    const second = await within(cellAt('d2', 0)).findByRole('textbox', { name: 'Search content...' });
    await waitFor(() => expect(within(cellAt('d1', 0)).queryByRole('textbox')).toBeNull());
    fireEvent.keyDown(second, { key: 'Tab', code: 'Tab', shiftKey: true });
    await within(cellAt('d1', 0)).findByRole('textbox', { name: 'Search content...' });
    expect(within(cellAt('d1', 1)).queryByRole('textbox')).toBeNull();
  });

  it('Tab commits the highlighted search result and opens the next date', async () => {
    // The batch search path (no EventSource) answers every query with two items.
    vi.stubGlobal('EventSource', undefined);
    const found = {
      items: [
        { id: 'src:item/5', title: 'Item Five', source: 'src', type: 'track' },
        { id: 'src:item/6', title: 'Item Six', source: 'src', type: 'track' },
      ],
    };
    const answer = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation(async (url) => {
      const path = new URL(url, location.origin).pathname;
      if (path === '/api/v1/content/query/search') return Response.json(found);
      return answer(url);
    });
    const { onEdit } = renderEditor({ columns, cellFor });
    const cell = cellAt('d1', 0);
    await within(cell).findByText('Item One');
    fireEvent.click(cell.querySelector('.content-display'));
    const input = await searchInputIn(cell);
    fireEvent.change(input, { target: { value: 'item' } });
    await screen.findByText('Item Six');
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' });
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Tab', code: 'Tab' });
    });
    expect(onEdit).toHaveBeenCalledWith({
      type: 'update-cell',
      itemUid: 'row-a',
      column: 'd1',
      changes: { input: 'src:item/6' },
    });
    await searchInputIn(cellAt('d2', 0));
  });

  it('Tab skips a held date', async () => {
    const held = [columns[0], { key: 'dh', label: 'Held', readOnly: true }, columns[1]];
    renderEditor({ columns: held, cellFor });
    const first = await openCell('d1', 0);
    fireEvent.keyDown(first, { key: 'Tab', code: 'Tab' });
    await within(cellAt('d2', 0)).findByRole('textbox', { name: 'Search content...' });
  });

  it('a cell that closes after Tab does not open again by itself', async () => {
    renderEditor({ columns, cellFor });
    const first = await openCell('d1', 0);
    fireEvent.keyDown(first, { key: 'Tab', code: 'Tab' });
    const second = await within(cellAt('d2', 0)).findByRole('textbox', { name: 'Search content...' });
    fireEvent.keyDown(second, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(within(cellAt('d2', 0)).queryByRole('textbox')).toBeNull());
    expect(within(cellAt('d1', 0)).queryByRole('textbox')).toBeNull();
  });

  it('Escape closes the cell and keeps its value', async () => {
    const { onEdit } = renderEditor({ columns, cellFor });
    const input = await openCell('d1', 0);
    fireEvent.change(input, { target: { value: 'src:item/7' } });
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });
    expect(await within(cellAt('d1', 0)).findByText('Item One')).toBeInTheDocument();
    expect(onEdit).not.toHaveBeenCalled();
  });
});

describe('layout', () => {
  it('marks the table as having columns only when it has them', () => {
    const { container, unmount } = renderEditor({ columns, cellFor });
    expect(container.querySelector('.lists-view.has-columns')).not.toBeNull();
    unmount();
    const plain = renderEditor({});
    expect(plain.container.querySelector('.has-columns')).toBeNull();
  });

  it('at narrow width shows one column: the focused one', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: query.includes('max-width: 700px'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    renderEditor({ columns, cellFor, focusColumn: 'd1' });
    expect(screen.getAllByTestId('column-heading').map((node) => node.textContent)).toEqual(['Jan 4']);
    expect(document.querySelectorAll('[data-column="d2"]').length).toBe(0);
    expect(document.querySelectorAll('[data-column="d1"]').length).toBe(2);
  });

  it('host indicators and modal sections reach each row', async () => {
    const { IconRepeat } = await import('@tabler/icons-react');
    renderEditor({
      columns,
      cellFor,
      indicatorsFor: (item) => (item.uid === 'row-a' ? [{ key: 'fills', icon: IconRepeat, label: 'Fills itself' }] : []),
      paramSectionsFor: () => [{ key: 'over-time', title: 'Over time', render: () => <p>How it fills</p> }],
    });
    const rowA = within(screen.getByTestId('item-row-0-0'));
    expect(rowA.getByRole('button', { name: 'Edit settings for Row A (Fills itself)' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('item-row-0-1')).getByRole('button', { name: /^Parameters for Row B/ }));
    expect(await screen.findByText('How it fills')).toBeInTheDocument();
  });
});
