import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { UnsavedGuardProvider } from '../shared/UnsavedGuardContext.jsx';

const daylightApi = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/api.mjs', () => ({ DaylightAPI: daylightApi }));

import DeviceEditor from './DeviceEditor.jsx';

function renderEditor(device) {
  daylightApi.mockResolvedValueOnce({ device });
  return render(
    <MantineProvider>
      <MemoryRouter initialEntries={['/admin/household/devices/tablet']}>
        <UnsavedGuardProvider>
          <Routes>
            <Route path="/admin/household/devices/:deviceId" element={<DeviceEditor />} />
          </Routes>
        </UnsavedGuardProvider>
      </MemoryRouter>
    </MantineProvider>,
  );
}

afterEach(() => {
  cleanup();
  daylightApi.mockReset();
});

describe('DeviceEditor Android kiosk app entry point', () => {
  it('shows a console link for a device on the Android kiosk app', async () => {
    renderEditor({
      id: 'tablet',
      type: 'tablet',
      content_control: { provider: 'daylight-android', host: 'kiosk.test' },
    });
    expect(await screen.findByRole('button', { name: 'Kiosk Console' })).toBeTruthy();
  });

  it('does not show the console link for other content providers', async () => {
    renderEditor({ id: 'tablet', type: 'linux-pc', content_control: { provider: 'websocket' } });
    await screen.findByText('tablet');
    expect(screen.queryByRole('button', { name: 'Kiosk Console' })).toBeNull();
  });
});
