import { describe, expect, it } from 'vitest';
import { getStaffPositionOnClef } from '../../../../../../__capabilities/music-notation/browser/model/pitch.js';
import { buildScheme, diatonicStaffShape } from './buildScheme.js';
import { STAFF_TIERS } from './dimensions.js';
import { identifyStaffAddress, squareToStaffAddress } from '../../PianoChessGame/staffAddress.js';

const CLEFS = ['treble', 'bass'];
const shapesFor = (tier, clef, texture) => {
  const pool = STAFF_TIERS[tier][clef];
  return pool.map((root, index) => ({ root, notes: diatonicStaffShape(index, pool, texture, clef === 'treble') }));
};
const lineSteps = (notes, clef) => notes
  .map((note) => getStaffPositionOnClef(note, clef).position)
  .slice(1)
  .map((position, i) => position - getStaffPositionOnClef(notes[i], clef).position);

describe('diatonicStaffShape engraves what its name says', () => {
  for (const tier of Object.keys(STAFF_TIERS).map(Number)) {
    for (const clef of CLEFS) {
      it(`tier ${tier} ${clef}: triads are stacked thirds, dyads are fifths, on the root asked for`, () => {
        for (const [texture, steps] of [['triad', [2, 2]], ['dyad', [4]]]) {
          for (const { root, notes } of shapesFor(tier, clef, texture)) {
            expect(lineSteps(notes, clef), `${texture} on ${root}: ${notes}`).toEqual(steps);
            expect(clef === 'treble' ? notes[0] : notes.at(-1)).toBe(root);
          }
        }
      });
    }
  }

  it('stacks the third and fifth above the root, past the top of the pool', () => {
    const pool = STAFF_TIERS[1].treble;
    expect(diatonicStaffShape(6, pool, 'triad', true)).toEqual([71, 74, 77]); // B D F
    expect(diatonicStaffShape(6, pool, 'dyad', true)).toEqual([71, 77]); // B F
    expect(diatonicStaffShape(4, STAFF_TIERS[0].treble, 'triad', true)).toEqual([67, 71, 74]); // G B D
  });

  it('keeps the key of the tier, and takes a clean triad where the tier offers both notes', () => {
    expect(diatonicStaffShape(2, STAFF_TIERS[4].treble, 'triad', true)).toEqual([64, 67, 70]); // E G B-flat
    expect(diatonicStaffShape(4, STAFF_TIERS[3].treble, 'triad', true)).toEqual([67, 71, 74]); // G B D
    expect(diatonicStaffShape(10, STAFF_TIERS[5].treble, 'triad', true)).toEqual([70, 74, 77]); // B-flat D F
  });

  it('stays inside the ranges the cards can draw', () => {
    for (const tier of Object.keys(STAFF_TIERS).map(Number)) {
      for (const [clef, low, high] of [['treble', 60, 84], ['bass', 40, 64]]) {
        for (const { notes } of shapesFor(tier, clef, 'triad')) {
          expect(Math.min(...notes)).toBeGreaterThanOrEqual(low);
          expect(Math.max(...notes)).toBeLessThanOrEqual(high);
        }
      }
    }
  });
});

describe('a board built from those shapes', () => {
  // Tier 0's two five-finger pools share middle C, so it has never been a board tier.
  for (const tier of [1, 2, 3, 4, 5]) {
    for (const texture of ['dyad', 'triad']) {
      it(`tier ${tier} ${texture}: every square can be played`, () => {
        const level = { vocabulary: 'staff', clefs: 'grand', texture, x: { tier }, y: { tier } };
        const { scheme, valid, errors } = buildScheme(level);
        expect(errors).toEqual([]);
        expect(valid).toBe(true);
        for (const file of 'abcdefgh') {
          for (let rank = 1; rank <= 8; rank += 1) {
            const square = `${file}${rank}`;
            expect(identifyStaffAddress(squareToStaffAddress(square, scheme).midis, scheme).square).toBe(square);
          }
        }
      });
    }
  }
});
