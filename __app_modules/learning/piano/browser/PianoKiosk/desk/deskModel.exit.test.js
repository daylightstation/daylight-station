import { describe, expect, it } from 'vitest';
import { cardBadge, nextSkill, pieceFocus, stripCards } from './deskModel.js';

const passages = [{ id: 'a', start: 0, end: 3, steps: { done: 1, total: 4 }, exitedToday: true }, { id: 'b', start: 4, end: 7, steps: { done: 0, total: 4 } }];
const piece = (extra) => ({ scoreId: 's', total: 2, silver: 0, gold: 0, passages, next: null, nextPassageId: null, ...extra });
const cardOf = (value) => stripCards({ pieces: [{ userId: 'u', name: 'U', piece: value }], courses: [] })[0];

describe('the home desk after an exit', () => {
  it('shows a pending win on its unit, a join included', () => {
    const card = cardOf(piece({ next: { passageId: 'a-b', skill: 'win', label: 'One more, just for fun', start: 0, end: 7 } }));
    expect(nextSkill(card)).toBe('One more, just for fun');
    expect(card.opens).toBe('a-b');
  });
  it('rests on a unit that was not exited when nothing is next', () => {
    expect(pieceFocus(piece({})).id).toBe('b');
  });
  it('opens no unit when the piece is done for today, or every unit was exited', () => {
    const done = cardOf(piece({ doneToday: true }));
    expect(done.focus).toBeNull();
    expect(done.opens).toBeUndefined();
    expect(nextSkill(done)).toBe('Done for today');
    expect(cardBadge(done).label).toBe('Done today');
    expect(pieceFocus(piece({ passages: [passages[0]] }))).toBeNull();
  });
});
