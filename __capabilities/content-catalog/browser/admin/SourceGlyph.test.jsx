import React from 'react';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../frontend/src/lib/appRegistry.js', async (original) => {
  const actual = await original();
  const apps = {
    'drawn-app': { label: 'Drawn App', icon: '/icons/drawn-app.svg', param: null },
    'plain-app': { label: 'Plain App', icon: null, param: null },
  };
  return {
    ...actual,
    getApp: (id) => apps[id] || null,
    resolveAppDisplay: (input) => {
      const appId = input?.startsWith('app:') ? input.slice(4).split('/')[0] : null;
      const entry = apps[appId];
      return entry ? { appId, paramValue: null, label: entry.label, paramName: null, fullId: input } : null;
    },
  };
});
vi.mock('./CapabilityWarning.jsx', () => ({ CapabilityWarning: () => null }));

const { default: SourceGlyph } = await import('./SourceGlyph.jsx');
const { default: ListsItemRow } = await import('./ListsItemRow.jsx');
const { ContentValueCard } = await import('./ContentDisplays.jsx');

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 404 }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

function inProviders(node) {
  return (
    <MantineProvider env="test">
      <MemoryRouter>
        <DndContext>{node}</DndContext>
      </MemoryRouter>
    </MantineProvider>
  );
}

function renderRow(item) {
  const row = { index: 0, ...item };
  return render(inProviders(
    <ListsItemRow
      item={row}
      onUpdate={vi.fn()}
      onDelete={vi.fn()}
      onToggleActive={vi.fn()}
      onDuplicate={vi.fn()}
      onEdit={vi.fn()}
      onMoveItem={vi.fn()}
      sectionIndex={0}
      sectionCount={1}
      sections={[{ title: 'Rows', items: [row] }]}
      itemCount={1}
    />,
  ));
}

describe('SourceGlyph', () => {
  it('uses the app’s registered icon', () => {
    const { container } = render(<SourceGlyph input="app:drawn-app" source="app" size={16} />);
    expect(container.querySelector('img')).toHaveAttribute('src', '/icons/drawn-app.svg');
  });

  it('uses an icon for the source when the app has none', () => {
    const { container } = render(<SourceGlyph input="app:plain-app" source="app" size={16} />);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).toBe('');
  });

  it('falls back to a neutral icon for an unknown source', () => {
    const { container } = render(<SourceGlyph input="elsewhere:1" source="elsewhere" size={16} />);
    expect(container.querySelector('svg')).not.toBeNull();
  });
});

describe('rows and cards without artwork', () => {
  it('a row with no image and an app input shows an icon, not a letter', () => {
    renderRow({ input: 'app:plain-app', action: 'Open', label: 'Game night' });
    const avatar = screen.getByRole('button', { name: 'Edit image for Game night' });
    expect(avatar.querySelector('svg')).not.toBeNull();
    expect(avatar.textContent).toBe('');
  });

  it('a content row with no thumbnail shows an icon, not a letter', () => {
    renderRow({ input: 'elsewhere:12345', action: 'Play', label: 'A show' });
    const avatar = screen.getByRole('button', { name: 'Edit image for A show' });
    expect(avatar.querySelector('svg')).not.toBeNull();
    expect(avatar.textContent).toBe('');
  });

  it('a content card with no thumbnail shows an icon, not a letter', () => {
    const info = { value: 'elsewhere:12345', title: 'Some Title', source: 'elsewhere', type: null, unresolved: false };
    const { container } = render(inProviders(<ContentValueCard value="elsewhere:12345" contentInfo={info} />));
    const avatar = container.querySelector('.mantine-Avatar-root');
    expect(avatar.querySelector('svg')).not.toBeNull();
    expect(avatar.textContent).toBe('');
  });
});
