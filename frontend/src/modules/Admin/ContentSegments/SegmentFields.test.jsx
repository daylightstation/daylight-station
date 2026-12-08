import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { SegmentFields } from './SegmentFields.jsx';

const seg = { type: 'segment', id: 's1', name: 'O Little Town', kind: 'song', song: 'o-little-town', start: 168.6, end: 398.6, confidence: 'guessed', handSet: false, confidenceSet: false };
const show = (props = {}) => render(<MantineProvider><SegmentFields segment={seg} kinds={['song', 'speech']} onChange={() => {}} onDelete={() => {}} {...props} /></MantineProvider>);

describe('SegmentFields', () => {
  it('shows the segment\'s name, song and span', () => {
    show();
    expect(screen.getByLabelText('Name').value).toBe('O Little Town');
    expect(screen.getByLabelText('Song').value).toBe('o-little-town');
    expect(document.querySelector('[data-edge="In"]').textContent).toBe('2:48.60');
    expect(document.querySelector('[data-edge="Out"]').textContent).toBe('6:38.60');
    expect(screen.getByText('230.0 s')).toBeTruthy();
  });
  it('Set in, Set out and Play segment call their actions', () => {
    const onSetIn = vi.fn(); const onSetOut = vi.fn(); const onPlayCut = vi.fn();
    show({ onSetIn, onSetOut, onPlayCut });
    fireEvent.click(screen.getByRole('button', { name: /Set in/ }));
    fireEvent.click(screen.getByRole('button', { name: /Set out/ }));
    fireEvent.click(screen.getByRole('button', { name: /Play segment/ }));
    expect(onSetIn).toHaveBeenCalledTimes(1); expect(onSetOut).toHaveBeenCalledTimes(1); expect(onPlayCut).toHaveBeenCalledTimes(1);
  });
  it('reports a name change and a delete', () => {
    const onChange = vi.fn(); const onDelete = vi.fn();
    show({ onChange, onDelete });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bethlehem' } });
    expect(onChange).toHaveBeenCalledWith({ name: 'Bethlehem' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete segment' }));
    expect(onDelete).toHaveBeenCalled();
  });
  it('an empty song is null', () => {
    const onChange = vi.fn();
    show({ onChange });
    fireEvent.change(screen.getByLabelText('Song'), { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith({ song: null });
  });
  it('disabled disables every control', () => {
    show({ disabled: true });
    expect(screen.getByLabelText('Name').disabled).toBe(true);
    expect(screen.getByLabelText('Song').disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Delete segment' }).disabled).toBe(true);
  });
});
