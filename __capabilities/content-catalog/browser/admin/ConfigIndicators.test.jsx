import React from 'react';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { IconRepeat } from '@tabler/icons-react';
import { expect, it, vi } from 'vitest';
import ConfigIndicators from './ConfigIndicators.jsx';

function renderIndicators(props) {
  return render(<MantineProvider env="test"><ConfigIndicators {...props} /></MantineProvider>);
}

it('renders a host indicator with its label as the accessible name', () => {
  renderIndicators({ item: { label: 'Row A' }, extra: [{ key: 'fills', icon: IconRepeat, label: 'Fills itself' }] });
  const indicator = screen.getByRole('img', { name: 'Fills itself' });
  expect(indicator.querySelector('svg')).not.toBeNull();
});

it('names host indicators beside the item’s own settings', () => {
  const onClick = vi.fn();
  renderIndicators({
    item: { label: 'Row A', shuffle: true },
    extra: [{ key: 'fills', icon: IconRepeat, label: 'Fills itself' }],
    onClick,
  });
  expect(screen.getByRole('button')).toHaveAccessibleName(/Fills itself/);
});

it('renders nothing without settings or host indicators', () => {
  const { container } = renderIndicators({ item: { label: 'Row A' }, extra: [] });
  expect(container.querySelector('svg')).toBeNull();
});

it('a host that returns null indicators gets the same as none', () => {
  const { container } = renderIndicators({ item: { label: 'Row A' }, extra: null });
  expect(container.querySelector('svg')).toBeNull();
});
