import React from 'react';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake registry: one app whose parameter declares options, one whose
// parameter is free text. Options come from a fake fetch.
const registry = vi.hoisted(() => ({
  apps: {
    chooser: { label: 'Chooser', icon: '/icons/chooser.svg', param: { name: 'person', options: 'people' } },
    board: { label: 'Board Game', icon: null, param: { name: 'definitionId' } },
  },
  fetchOptions: null,
}));

vi.mock('../../../../frontend/src/lib/appRegistry.js', () => ({
  getApp: (id) => registry.apps[id] || null,
  resolveAppDisplay: (input) => {
    if (!input?.startsWith('app:')) return null;
    const [appId, ...rest] = input.slice(4).split('/');
    const entry = registry.apps[appId];
    if (!entry) return null;
    return { appId, paramValue: rest.join('/') || null, label: entry.label, paramName: entry.param?.name || null };
  },
  resolveParamOptions: (param) => (param?.options ? registry.fetchOptions(param.options) : Promise.resolve(null)),
}));

const { ContentValueCard } = await import('./ContentDisplays.jsx');

const people = [
  { value: 'person-1', label: 'Person One', thumbnail: '/img/person-1.jpg' },
  { value: 'person-2', label: 'Person Two', thumbnail: '/img/person-2.jpg' },
];

// Options are cached per parameter spec, so each test gets a spec of its own.
let specNumber = 0;

beforeEach(() => {
  specNumber += 1;
  registry.apps.chooser.param = { name: 'person', options: `people-${specNumber}` };
  registry.fetchOptions = vi.fn(async () => {
    const response = await fetch('/fake/options');
    return response.json();
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(people));
});

// The app's own display info, as the row resolves it today (raw value in the title).
function appInfo(value, label) {
  return { value, title: `${label} / ${value.split('/').slice(1).join('/')}`, source: 'app', type: 'app', unresolved: false };
}

function renderCard(value, label) {
  return render(
    <MantineProvider env="test">
      <ContentValueCard value={value} contentInfo={appInfo(value, label)} onStartEdit={() => {}} />
    </MantineProvider>,
  );
}

function artworkSource(container) {
  const image = container.querySelector('img');
  if (image) return image.getAttribute('src');
  return container.querySelector('[data-shimmer-src]')?.getAttribute('data-shimmer-src') || null;
}

describe('an app parameter with declared options', () => {
  it('renders the option’s name and picture, with the app as the secondary line', async () => {
    const { container } = renderCard('app:chooser/person-1', 'Chooser');
    expect(await screen.findByText('Person One')).toBeInTheDocument();
    expect(screen.getByText('Chooser')).toBeInTheDocument();
    expect(artworkSource(container)).toBe('/img/person-1.jpg');
    expect(container.textContent).not.toContain('person-1');
  });

  it('shows the app name while the options load, never the raw value', () => {
    registry.fetchOptions = vi.fn(() => new Promise(() => {}));
    const { container } = renderCard('app:chooser/person-2', 'Chooser');
    expect(screen.getByText('Chooser')).toBeInTheDocument();
    expect(container.querySelector('.text-shimmer, .avatar-shimmer')).not.toBeNull();
    expect(container.textContent).not.toContain('person-2');
  });

  it('renders "Not found" for a value no option matches, and never the raw value', async () => {
    const { container } = renderCard('app:chooser/person-9', 'Chooser');
    expect(await screen.findByText('Not found')).toBeInTheDocument();
    expect(container.textContent).not.toContain('person-9');
  });

  it('reads one app’s options once for many cards', async () => {
    const fetchOptions = vi.fn(async () => people);
    registry.fetchOptions = fetchOptions;
    renderCard('app:chooser/person-1', 'Chooser');
    renderCard('app:chooser/person-2', 'Chooser');
    expect(await screen.findByText('Person One')).toBeInTheDocument();
    expect(await screen.findByText('Person Two')).toBeInTheDocument();
    expect(fetchOptions).toHaveBeenCalledTimes(1);
  });
});

describe('an app parameter without options', () => {
  it('renders the app’s label and no slash-joined raw string', () => {
    const { container } = renderCard('app:board/round-one:night', 'Board Game');
    expect(screen.getByText('Board Game')).toBeInTheDocument();
    expect(container.textContent).not.toContain('round-one');
    expect(container.textContent).not.toContain(' / ');
  });
});

describe('other values', () => {
  it('an app with no parameter renders as before', () => {
    render(
      <MantineProvider env="test">
        <ContentValueCard
          value="app:chooser"
          contentInfo={{ value: 'app:chooser', title: 'Chooser', source: 'app', type: 'app', unresolved: false }}
        />
      </MantineProvider>,
    );
    expect(screen.getByText('Chooser')).toBeInTheDocument();
  });
});
