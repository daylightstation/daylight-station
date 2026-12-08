import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProportionBar } from './ProportionBar.jsx';

const parts = [{ label: 'verified', value: 0, tone: 'success' }, { label: 'derived', value: 5, tone: 'info' }, { label: 'guessed', value: 6, tone: 'warning' }];

describe('ProportionBar', () => {
  it('draws only the parts with a value, sized by share, and reads as one sentence', () => {
    const { container } = render(<ProportionBar parts={parts} />);
    const drawn = container.querySelectorAll('.ds-proportion__part');
    expect(drawn).toHaveLength(2);
    expect(drawn[0].className).toContain('is-info');
    expect(drawn[0].style.flexGrow).toBe('5');
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('5 derived, 6 guessed of 11');
  });
  it('an empty whole is an empty track', () => {
    const { container } = render(<ProportionBar parts={[]} />);
    expect(container.querySelectorAll('.ds-proportion__part')).toHaveLength(0);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('nothing yet');
  });
});
