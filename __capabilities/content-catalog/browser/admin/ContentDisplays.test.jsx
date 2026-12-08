import { afterEach, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { ContentValueCard } from './ContentDisplays.jsx';
import { fetchContentMetadata } from './catalogContentInfo.js';
import { useApiResource } from '../../../../frontend/src/lib/hooks/useApiResource.js';
import { catalogDescriptorOptions } from '../lib/catalogDescriptor.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('expires a shared metadata read during body parsing and lets the same key recover', async () => {
  vi.useFakeTimers();
  const body = Promise.withResolvers();
  const readBody = vi.fn(() => body.promise);
  let signal;
  const fetchMetadata = vi.fn()
    .mockImplementationOnce(async (_url, options) => {
      signal = options.signal;
      signal.addEventListener('abort', () => body.reject(signal.reason), { once: true });
      return { ok: true, json: readBody };
    })
    .mockResolvedValueOnce(Response.json({ title: 'Recovered title' }));
  vi.stubGlobal('fetch', fetchMetadata);

  const value = 'plex:metadata-deadline';
  const first = fetchContentMetadata(value);
  const concurrent = fetchContentMetadata(value);
  await vi.advanceTimersByTimeAsync(4999);
  expect(fetchMetadata).toHaveBeenCalledOnce();
  expect(readBody).toHaveBeenCalledOnce();
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(signal.aborted).toBe(true);
  const unresolved = {
    value, title: 'metadata-deadline', source: 'plex', type: null, unresolved: true, unreachable: true,
  };
  await expect(Promise.all([first, concurrent])).resolves.toEqual([unresolved, unresolved]);

  const recovered = await fetchContentMetadata(value);
  expect(recovered).toMatchObject({ value, title: 'Recovered title', unresolved: false });
  expect(await fetchContentMetadata(value)).toEqual(recovered);
  expect(fetchMetadata).toHaveBeenCalledTimes(2);
});

it('keeps the original deadline when Item Details retries a transient descriptor failure', async () => {
  vi.useFakeTimers();
  const body = Promise.withResolvers();
  const fetchMetadata = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce({ ok: true, json: () => body.promise });
  vi.stubGlobal('fetch', fetchMetadata);

  const value = 'plex:metadata-retry-deadline';
  const path = '/api/v1/info/plex/metadata-retry-deadline';
  const useDetails = () => useApiResource(path, { ...catalogDescriptorOptions, retryTransient: true });
  const first = renderHook(useDetails);
  const warming = fetchContentMetadata(value);
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });

  const second = renderHook(useDetails);
  expect(fetchMetadata).toHaveBeenCalledOnce();
  await act(async () => { await vi.advanceTimersByTimeAsync(4499); });
  expect(fetchMetadata).toHaveBeenCalledTimes(2);
  const retrySignal = fetchMetadata.mock.calls[1][1].signal;
  expect(retrySignal.aborted).toBe(false);

  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(retrySignal.aborted).toBe(true);
  await expect(warming).resolves.toMatchObject({ value, unresolved: true });
  expect(first.result.current.error?.message).toBe('Resource GET timed out');
  expect(second.result.current.error).toBe(first.result.current.error);
  body.resolve({ title: 'Late result' });
});

it('keeps the resolving label still while hidden and resumes elapsed time from the original lookup', () => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const view = render(<MantineProvider>
    <ContentValueCard value="plex:42" />
  </MantineProvider>);
  const label = screen.getByText('Resolving...');
  act(() => { vi.advanceTimersByTime(2000); });
  expect(label).toHaveTextContent('Resolving... 2s');
  act(() => {
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(7500);
  });
  expect(label).toHaveTextContent('Resolving... 2s');
  act(() => {
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(label).toHaveTextContent('Resolving... 9s');
  view.unmount();
});

it('content that cannot be found reads "Not found" with its source glyph; the id is only in the tooltip', () => {
  const info = { value: 'plex:99999', title: '99999', source: 'plex', type: null, unresolved: true };
  const { container } = render(<MantineProvider>
    <ContentValueCard value="plex:99999" contentInfo={info} />
  </MantineProvider>);
  const display = container.querySelector('.content-display--unresolved');
  expect(display.textContent).toContain('Not found');
  expect(display.textContent).not.toContain('99999');
  expect(display.getAttribute('title')).toBe('This could not be found. plex:99999');
  const avatar = display.querySelector('.mantine-Avatar-root');
  expect(avatar.querySelector('svg')).not.toBeNull();
  expect(avatar.textContent).toBe('');
});

it('content that cannot be found shows the last title known for it', () => {
  const info = { value: 'plex:99999', title: '99999', source: 'plex', type: null, unresolved: true };
  render(<MantineProvider>
    <ContentValueCard value="plex:99999" contentInfo={info} knownTitle="The Old Film" />
  </MantineProvider>);
  expect(screen.getByText('Not found: The Old Film')).toBeTruthy();
});

it('content whose source cannot be reached says so, with no instruction', () => {
  const info = { value: 'plex:99999', title: '99999', source: 'plex', type: null, unresolved: true, unreachable: true };
  const { container } = render(<MantineProvider>
    <ContentValueCard value="plex:99999" contentInfo={info} knownTitle="The Old Film" />
  </MantineProvider>);
  const display = container.querySelector('.content-display--unreachable');
  expect(display.textContent).toContain('Can\'t reach Plex right now');
  expect(display.textContent).not.toContain('Not found');
  expect(display.textContent).not.toContain('Choose');
  expect(display.textContent).not.toContain('99999');
});

it('only a definite "no such item" reads as not found; any other failure is unreachable', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (String(url).includes('gone')) return Response.json({ message: 'Not found' }, { status: 404 });
    return Response.json({ message: 'Unavailable' }, { status: 500 });
  }));
  const gone = await fetchContentMetadata('plex:gone-77');
  expect(gone.unresolved).toBe(true);
  expect(gone.unreachable).toBeFalsy();
  const down = await fetchContentMetadata('plex:down-77');
  expect(down.unresolved).toBe(true);
  expect(down.unreachable).toBe(true);
});
