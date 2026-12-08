import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import fixture from '../../../../../shared/contracts/content-segments/__fixtures__/1995.model.json';
import { SegmentTree } from './SegmentTree.jsx';
import { setSpan } from './segmentTree.js';

const show = (props = {}) => render(<MantineProvider><SegmentTree root={fixture.root} saved={fixture.root} selected={[]} onSelect={() => {}} {...props} /></MantineProvider>);

describe('SegmentTree', () => {
  it('lists segments in play order under their groups, with span and a confidence icon', () => {
    show();
    const rows = [...document.querySelectorAll('[data-row-id]')];
    expect(rows.map((r) => r.getAttribute('data-row-id'))).toEqual(['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10']);
    expect(rows[1].textContent).toContain('O Little Town of Bethlehem');
    expect(rows[1].textContent).toContain('2:48.6–6:38.6');
    expect(rows[1].querySelector('[data-conf]').getAttribute('aria-label')).toBe('Guessed');
    expect(rows[2].querySelector('[data-conf]').getAttribute('aria-label')).toBe('One signal');
  });
  it('marks a changed row dirty and shows the first error on its row', () => {
    const root = setSpan(fixture.root, 's2', [401.1, 580]);
    show({ root, error: { id: 's3', message: 'A span overlaps the previous one.' } });
    expect(document.querySelector('[data-row-id="s2"]').getAttribute('data-dirty')).toBe('true');
    expect(screen.getByText('A span overlaps the previous one.').closest('[data-row-id]').getAttribute('data-row-id')).toBe('s3');
  });
  it('a click selects, a Shift-click extends; Ungroup sits on a group header', () => {
    const onSelect = vi.fn(); const onUngroup = vi.fn();
    show({ onSelect, onUngroup });
    fireEvent.click(document.querySelector('[data-row-id="s4"]'), { shiftKey: true });
    expect(onSelect).toHaveBeenCalledWith('s4', { shift: true });
    fireEvent.click(screen.getAllByRole('button', { name: 'Ungroup' })[1]);
    expect(onUngroup).toHaveBeenCalledWith('g1');
  });
  it('renders the root in place: segments between root groups sit where they play', () => {
    const root = [fixture.root[0], ...fixture.root[1].children, ...fixture.root.slice(2)];
    show({ root, saved: root });
    const order = [...document.querySelectorAll('[data-row-id], [data-group-id]')].map((e) => e.getAttribute('data-row-id') || e.getAttribute('data-group-id'));
    expect(order).toEqual(['g0', 's0', 's1', 's2', 's3', 's4', 's5', 'g2', 's6', 's7', 'g3', 's8', 'g4', 's9', 's10']);
  });
  it('Rename edits the title in place: Enter calls onRename with the trimmed title, Esc does not', () => {
    const onRename = vi.fn();
    show({ onRename });
    fireEvent.click(screen.getByRole('button', { name: 'Rename Opening' }));
    const input = screen.getByRole('textbox', { name: 'Group title' });
    expect(input.value).toBe('Opening');
    fireEvent.change(input, { target: { value: 'Nope' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox', { name: 'Group title' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Rename Opening' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Group title' }), { target: { value: '  Prelude  ' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Group title' }), { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith('g0', 'Prelude');
  });
  it('Rename and Ungroup are off when disabled; structureDisabled turns off Ungroup alone', () => {
    show({ disabled: true });
    expect(screen.getByRole('button', { name: 'Rename Opening' }).disabled).toBe(true);
    cleanup();
    show({ structureDisabled: true });
    expect(screen.getByRole('button', { name: 'Rename Opening' }).disabled).toBe(false);
    expect(screen.getAllByRole('button', { name: 'Ungroup' })[0].disabled).toBe(true);
  });
  it('a group collapses', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Opening' }));
    expect(document.querySelector('[data-row-id="s0"]')).toBeNull();
    expect(document.querySelector('[data-row-id="s3"]')).not.toBeNull();
  });
});
