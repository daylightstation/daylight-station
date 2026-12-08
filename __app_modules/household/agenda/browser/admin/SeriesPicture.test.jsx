import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, renderPlanner, screen, stubCatalog, waitFor, waitForTable } from './journeys/harness.jsx';
import { createFakeServer } from './journeys/fakeServer.js';
import { eveningSeries } from './journeys/fixtures.js';

vi.mock('../../../../../__capabilities/content-catalog/browser/admin/CapabilityWarning.jsx', () => ({
  CapabilityWarning: () => null,
}));
// The Lists image picker, reduced to its contract: it shows the current picture and saves each pick.
vi.mock('../../../../../__capabilities/content-catalog/browser/admin/ImagePickerModal.jsx', () => ({
  default: ({ opened, currentImage, onSave, onClose }) => (opened ? (
    <div role="dialog" aria-label="Image picker">
      <output data-testid="current-picture">{currentImage ?? 'none'}</output>
      <button type="button" onClick={() => onSave('/media/img/lists/art.jpg')}>Pick art</button>
      <button type="button" onClick={() => onSave(null)}>Remove</button>
      <button type="button" onClick={onClose}>Done</button>
    </div>
  ) : null),
}));

beforeEach(() => {
  stubCatalog();
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('the planner header changes the series picture from its menu and from the picture itself', async () => {
  const server = createFakeServer(eveningSeries());
  renderPlanner({ server });
  await waitForTable();

  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Picture…' }));
  expect(screen.getByTestId('current-picture').textContent).toBe('none');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Pick art' }));
  });
  const [, image, etag] = server.requests.find(([kind]) => kind === 'setSeriesImage');
  expect(image).toBe('/media/img/lists/art.jpg');
  // The first pick sends the ETag the table carried (the fixture's table has none).
  expect(etag).toBeUndefined();
  // The planner reads the series again and shows the new picture.
  await waitFor(() => expect(screen.getByTestId('current-picture').textContent).toBe('/media/img/lists/art.jpg'));
  await waitFor(() => expect(screen.getByRole('img', { name: 'Family Night' })).toBeTruthy());

  // A second pick in the same sitting uses the ETag the first one answered with.
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  });
  const calls = server.requests.filter(([kind]) => kind === 'setSeriesImage');
  expect(calls[1][1]).toBeNull();
  expect(calls[1][2]).toMatch(/^"picture-/);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));

  fireEvent.click(screen.getByRole('button', { name: 'Picture' }));
  await waitFor(() => expect(screen.getByTestId('current-picture').textContent).toBe('none'));
});
