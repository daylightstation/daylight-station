import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { Kbd } from './Kbd.jsx';

describe('Kbd', () => {
  it('prints one key, or keys pressed together joined by a plus', () => {
    const { container, rerender } = render(<Kbd keys="Tab" />);
    expect([...container.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(['Tab']);
    rerender(<Kbd keys={['Shift', 'Tab']} />);
    expect([...container.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(['Shift', 'Tab']);
    expect(container.textContent).toBe('Shift+Tab');
  });
});
