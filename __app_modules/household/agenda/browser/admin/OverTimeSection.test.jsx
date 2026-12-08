import React from 'react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OverTimeSection, { peopleTemplate } from './OverTimeSection.jsx';
import PlayersSection from './PlayersSection.jsx';
import {
  cellAt, clickCounter, renderPlanner, stubCatalog, waitForTable,
} from './journeys/harness.jsx';
import { createFakeServer } from './journeys/fakeServer.js';
import { eveningSeries } from './journeys/fixtures.js';
import { ListsContext } from '../../../../../__capabilities/content-catalog/browser/admin/ListsContext.js';

vi.mock('../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));

const RULE_WORDS = /\b(repeat|rotate|next|pick)\b/;
const listsContext = { sections: [], flatItems: [], contentInfoMap: new Map(), setContentInfo: () => {} };

function renderSection(row, props = {}) {
  const onChange = vi.fn();
  const checkRule = props.checkRule || vi.fn(async () => ({ document: { ok: true } }));
  render(
    <MantineProvider env="test">
      <MemoryRouter>
        <ListsContext.Provider value={listsContext}>
          <OverTimeSection row={row} onChange={onChange} checkRule={checkRule} />
        </ListsContext.Provider>
      </MemoryRouter>
    </MantineProvider>,
  );
  return { onChange, checkRule };
}

async function pickIn(name, value, shown = /Choose|Add one/) {
  const picker = screen.getByLabelText(name);
  fireEvent.click(within(picker).getByText(shown));
  const input = await within(picker).findByLabelText('Search content...');
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
}

beforeEach(() => {
  stubCatalog();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const appRow = { title: 'Featured', item: { input: 'app:bank/person-1', action: 'Open' }, rule: { kind: 'repeat' } };

describe('OverTimeSection', () => {
  it('"Same every week" and "Choose each week" set the row at once', () => {
    const { onChange } = renderSection({ ...appRow, rule: { kind: 'pick', when_empty: 'hold' } });
    fireEvent.click(screen.getByText('Same every week'));
    expect(onChange).toHaveBeenLastCalledWith({ rule: { kind: 'repeat' } });
    fireEvent.click(screen.getByText('Choose each week'));
    expect(onChange).toHaveBeenLastCalledWith({ rule: { kind: 'pick', when_empty: 'hold' } });
    fireEvent.click(screen.getByLabelText('Leave it off'));
    expect(onChange).toHaveBeenLastCalledWith({ rule: { kind: 'pick', when_empty: 'off' } });
  });

  it('"Take turns" goes through everyone, or through a list built with the picker', async () => {
    const { onChange } = renderSection(appRow);
    fireEvent.click(screen.getByText('Take turns'));
    fireEvent.click(screen.getByLabelText('Everyone in turn'));
    const everyone = { kind: 'rotate', over: 'people', value: 'app:bank/{person.id}' };
    expect(onChange).toHaveBeenLastCalledWith({ rule: everyone });
    fireEvent.click(screen.getByLabelText('These, in turn'));
    await pickIn('Add a turn', 'src:item/1');
    const these = { kind: 'rotate', values: ['src:item/1'] };
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ rule: these }));
  });

  it('only a row that opens an app can go through everyone', () => {
    expect(peopleTemplate({ item: { input: 'src:item/1' } })).toBeNull();
    renderSection({ ...appRow, item: { input: 'src:item/1', action: 'Play' } });
    fireEvent.click(screen.getByText('Take turns'));
    expect(screen.getByLabelText('Everyone in turn')).toBeDisabled();
  });

  it('"In order from…" checks the source and says so when it cannot be played in order', async () => {
    const refusal = Object.assign(new Error('nope'), { status: 422 });
    const checkRule = vi.fn(async (within) => {
      if (within === 'src:item/7') {
        throw refusal;
      }
      return { document: { ok: true } };
    });
    const { onChange } = renderSection(appRow, { checkRule });
    fireEvent.click(screen.getByText('In order from…'));
    await pickIn('Play in order from', 'src:item/7');
    expect(await screen.findByRole('alert')).toHaveTextContent('This can\'t be played in order.');
    expect(onChange).not.toHaveBeenCalled();
    await pickIn('Play in order from', 'src:item/1', 'Item Seven');
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ rule: { kind: 'next', within: 'src:item/1' } }));
  });

  it('never shows the rule names', () => {
    renderSection(appRow);
    for (const choice of ['Take turns', 'In order from…', 'Choose each week', 'Same every week']) {
      fireEvent.click(screen.getByText(choice));
      expect(document.body.textContent).not.toMatch(RULE_WORDS);
    }
  });
});

describe('PlayersSection', () => {
  const Panel = ({ participants }) => {
    const names = participants.map((person) => person.display.name).join(', ');
    return <div>Panel for {names}</div>;
  };
  const editor = {
    consumer: { id: 'games', version: 1 },
    Panel,
    defaultSettings: () => ({}),
    remapParticipantKeys: ({ settings }) => settings,
  };
  const people = [
    { id: 'p1', display: { name: 'Person One', avatar: { kind: 'user-avatar', userId: 'person-1' } } },
    { id: 'p2', display: { name: 'Person Two', avatar: null } },
  ];

  it('chooses players by portrait and name, and passes them to the activity editor', () => {
    const onChange = vi.fn();
    const setup = { participants: { mode: 'explicit', ids: ['p1'] }, settings: {}, consumer: editor.consumer };
    render(
      <MantineProvider env="test">
        <PlayersSection setup={setup} people={people} editor={editor} onChange={onChange} name="row" />
      </MantineProvider>,
    );
    expect(screen.getByText('Panel for Person One')).toBeTruthy();
    expect(document.querySelector('img[src*="person-1"]')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Person Two'));
    expect(onChange.mock.calls[0][0].participants).toEqual({ mode: 'explicit', ids: ['p1', 'p2'] });
  });
});

describe('the planner\'s parameters modal', () => {
  it('has "Over time" for every row, and "Players" only where an activity editor matches', async () => {
    const fixture = eveningSeries();
    const server = createFakeServer(fixture);
    const consumer = { id: 'games', version: 1 };
    server.describe = async (target) => {
      const isGame = target.value === 'gratitude';
      return { document: isGame ? { consumer, editorKey: 'games', selectorSupport: ['all', 'explicit'] } : null };
    };
    const editors = { games: { consumer, Panel: () => <div>Game settings</div>, defaultSettings: () => ({}) } };
    renderPlanner({ server, editors });
    await waitForTable();
    const clicks = clickCounter();
    const gameRow = cellAt('2026-01-04', 'Game').closest('.item-row');
    await waitFor(() => expect(within(gameRow).getByRole('button', { name: /Parameters for Game/ })).toBeTruthy());
    await clicks.click(within(gameRow).getByRole('button', { name: /Parameters for Game/ }));
    expect(await screen.findByRole('region', { name: 'Over time' })).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Players' })).toBeTruthy();
    expect(screen.getByText('Game settings')).toBeTruthy();
    const reviewRow = cellAt('2026-01-04', 'Review').closest('.item-row');
    // The open modal hides the table from the accessibility tree.
    const reviewGear = within(reviewRow).getByRole('button', { name: /Parameters for Review/, hidden: true });
    expect(reviewGear.getAttribute('aria-label')).toBe('Parameters for Review: Over time');
  });

  it('marks a row that fills itself in the Config column', async () => {
    renderPlanner({ fixture: eveningSeries() });
    await waitForTable();
    const featured = cellAt('2026-01-04', 'Featured').closest('.item-row');
    expect(within(featured).getByLabelText(/Takes turns by itself/)).toBeTruthy();
  });
});
