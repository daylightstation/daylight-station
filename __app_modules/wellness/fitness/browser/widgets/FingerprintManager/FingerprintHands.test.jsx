import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FingerprintHands from './FingerprintHands.jsx';

describe('FingerprintHands quality meter', () => {
  const quality = { 'right-index': { passed: 5, total: 5, grade: 'strong' }, 'left-thumb': { passed: 0, total: 5, grade: 'weak' } };
  const draw = () => render(<FingerprintHands enrolled={['right-index', 'left-thumb', 'left-index']} quality={quality} />);

  it('fills one segment per agreeing scan, coloured by grade', () => {
    draw();
    const strong = screen.getByLabelText(/right index.*5 of 5/i);
    expect(strong.querySelectorAll('.fp-meter__seg--on')).toHaveLength(5);
    expect(strong.className).toContain('fp-tip--strong');
    const weak = screen.getByLabelText(/left thumb.*0 of 5/i);
    expect(weak.querySelectorAll('.fp-meter__seg')).toHaveLength(5);
    expect(weak.querySelectorAll('.fp-meter__seg--on')).toHaveLength(0);
    expect(weak.className).toContain('fp-tip--weak');
  });

  it('draws no meter for a print with no reading', () => {
    draw();
    expect(screen.getByLabelText(/left index.*enrolled$/i).querySelector('.fp-meter')).toBeNull();
  });
});
