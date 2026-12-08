import React from 'react';
import { MantineProvider } from '@mantine/core';
import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ItemParamsModal from './ItemParamsModal.jsx';

const stubType = {
  id: 'stub',
  label: 'Stub',
  matches: () => true,
  summary: () => 'Defaults',
  Editor: () => <p>Type editor</p>,
};

const sections = [{ key: 'over-time', title: 'Over time', render: ({ item }) => <p>{`Section for ${item.label}`}</p> }];

function renderModal(props) {
  return render(
    <MantineProvider env="test">
      <ItemParamsModal opened onClose={vi.fn()} item={{ label: 'Row A' }} itemLabel="Row A" onUpdate={vi.fn()} {...props} />
    </MantineProvider>,
  );
}

it('renders a host section below the type’s editor', async () => {
  renderModal({ paramsType: stubType, sections });
  const dialog = await screen.findByRole('dialog');
  const text = dialog.textContent;
  expect(within(dialog).getByText('Over time')).toBeInTheDocument();
  expect(within(dialog).getByText('Section for Row A')).toBeInTheDocument();
  expect(text.indexOf('Type editor')).toBeLessThan(text.indexOf('Over time'));
});

it('opens with sections alone when the row has no parameter type', async () => {
  const onClose = vi.fn();
  renderModal({ paramsType: null, sections, onClose });
  const dialog = await screen.findByRole('dialog', { name: 'Row A' });
  expect(within(dialog).getByText('Section for Row A')).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
  within(dialog).getByRole('button', { name: 'Done' }).click();
  expect(onClose).toHaveBeenCalled();
});
