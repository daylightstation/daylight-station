import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useDateCellActions } from './dateCellActions.js';

const both = [{ key: 'd1', label: 'Jan 4' }, { key: 'd2', label: 'Jan 11' }];

it('an open request for a date that is no longer shown is dropped', () => {
  const { result, rerender } = renderHook(({ columns }) => useDateCellActions(columns, vi.fn()), {
    initialProps: { columns: both },
  });
  act(() => result.current.actions.tabOut('row-a', 'd1', 1));
  expect(result.current.request).toMatchObject({ itemUid: 'row-a', column: 'd2' });
  rerender({ columns: [both[0]] });
  expect(result.current.request).toBeNull();
  rerender({ columns: both });
  expect(result.current.request).toBeNull();
});

it('a request whose date is still shown waits for its cell', () => {
  const { result, rerender } = renderHook(({ columns }) => useDateCellActions(columns, vi.fn()), {
    initialProps: { columns: both },
  });
  act(() => result.current.actions.tabOut('row-a', 'd1', 1));
  rerender({ columns: [...both] });
  expect(result.current.request).toMatchObject({ column: 'd2' });
});
