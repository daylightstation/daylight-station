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
});

