import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ActionStaff } from './ActionStaff.jsx';
import { TETRIS_ACTION_CHROME } from '../../../PianoTetris/PianoTetris.jsx';
import { SIDE_SCROLLER_ACTION_CHROME } from '../../../SideScrollerGame/SideScrollerGame.jsx';

const ACTION_CHROME = { ...TETRIS_ACTION_CHROME, ...SIDE_SCROLLER_ACTION_CHROME };

describe('ActionStaff', () => {
  it.each([
    ['moveLeft', 'Move left'],
    ['rotateCW', 'Rotate right'],
    ['hardDrop', 'Drop'],
    ['jump', 'Jump'],
    ['duck', 'Duck'],
  ])('names the %s icon rather than exposing an anonymous SVG', (action, label) => {
    const { container } = render(<ActionStaff {...ACTION_CHROME[action]} targetPitches={[60]} />);
    expect(container.querySelector('.action-staff__icon').getAttribute('aria-label')).toBe(label);
  });

  it('passes an explicit clef through to the staff', () => {
    const { container } = render(<ActionStaff targetPitches={[55]} clef="treble" />);
    expect(container.querySelector('.action-staff__clef').getAttribute('data-clef')).toBe('treble');
  });

  it('shows a chord symbol in place of the staff', () => {
    const { container } = render(<ActionStaff targetPitches={[60]} symbol="Cm/G" />);
    expect(container.querySelector('.action-staff__chord').textContent).toBe('Cm/G');
    expect(container.querySelector('.action-staff__staff-area')).toBeNull();
  });

  it('draws a two-staff card as a treble staff over a bass staff, each with its own notes', () => {
    const { container } = render(
      <ActionStaff targetPitches={[48, 64]} staves={[{ clef: 'treble', pitches: [64] }, { clef: 'bass', pitches: [48] }]} />,
    );
    const clefs = [...container.querySelectorAll('.action-staff__grand .action-staff__clef')].map((el) => el.getAttribute('data-clef'));
    expect(clefs).toEqual(['treble', 'bass']);
    expect(container.querySelectorAll('.action-staff__grand .action-staff__staff-area')).toHaveLength(2);
  });
});
