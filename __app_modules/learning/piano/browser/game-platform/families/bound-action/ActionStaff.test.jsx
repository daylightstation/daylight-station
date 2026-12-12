import { describe, expect, it, vi, afterEach } from 'vitest';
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

  it('by pitch class a held C2 greens a C5 target on the treble staff, with no ghost', () => {
    const staves = [{ clef: 'treble', pitches: [72] }, { clef: 'bass', pitches: [48] }];
    const { container } = render(<ActionStaff staves={staves} activeNotes={[36]} byPitchClass />);
    const treble = container.querySelector('.action-staff__grand .action-staff__staff-area');
    expect(treble.querySelector('.action-staff__note')).toHaveClass('action-staff__note--hit');
    expect(container.querySelectorAll('.action-staff__ghost')).toHaveLength(0);
  });

  it('by pitch class a wrong held key is ghosted once on a grand staff, on the staff it belongs to', () => {
    const staves = [{ clef: 'treble', pitches: [72] }, { clef: 'bass', pitches: [48] }];
    const { container } = render(<ActionStaff staves={staves} activeNotes={[62]} byPitchClass />);
    const areas = container.querySelectorAll('.action-staff__grand .action-staff__staff-area');
    expect(areas[0].querySelectorAll('.action-staff__ghost')).toHaveLength(1);
    expect(areas[1].querySelectorAll('.action-staff__ghost')).toHaveLength(0);
  });

  describe('fitWidth measures the staff it is drawing now', () => {
    const observed = [];
    afterEach(() => { vi.unstubAllGlobals(); observed.length = 0; });
    const stub = () => {
      vi.stubGlobal('ResizeObserver', class { observe(el) { observed.push(el); } disconnect() {} });
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 150, top: 0, left: 0, right: 300, bottom: 150 });
    };

    it('re-observes the new staff area when a single staff becomes a grand staff', () => {
      stub();
      const { container, rerender } = render(<ActionStaff targetPitches={[60]} fitWidth />);
      const single = container.querySelector('.action-staff__staff-area');
      expect(observed).toContain(single);
      rerender(<ActionStaff staves={[{ clef: 'treble', pitches: [72] }, { clef: 'bass', pitches: [48] }]} fitWidth />);
      const grand = container.querySelector('.action-staff__grand .action-staff__staff-area');
      expect(observed).toContain(grand);
      expect(container.contains(single)).toBe(false);
    });

    it('draws card-wide, clef left, once measured; classic box when fitWidth is off', () => {
      stub();
      const wide = render(<ActionStaff targetPitches={[60]} fitWidth />);
      expect(wide.container.querySelector('.action-staff__notation-svg')).toHaveAttribute('preserveAspectRatio', 'xMinYMid meet');
      const classic = render(<ActionStaff targetPitches={[60]} />);
      expect(classic.container.querySelector('.action-staff__notation-svg')).toHaveAttribute('preserveAspectRatio', 'xMidYMid meet');
    });
  });
});
