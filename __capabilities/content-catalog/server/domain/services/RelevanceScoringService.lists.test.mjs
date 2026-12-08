import { describe, it, expect } from 'vitest';
import { RelevanceScoringService } from './RelevanceScoringService.mjs';

const list = (title, extra = {}) => ({
  id: 'watchlist:x', source: 'list', title,
  metadata: { category: 'list', ...extra },
});
const movie = (title) => ({ id: 'plex:1', source: 'plex', title, metadata: { category: 'work' } });
const show = (title) => ({ id: 'plex:2', source: 'plex', title, metadata: { category: 'series' } });

describe('RelevanceScoringService: household lists lead', () => {
  it('ranks a list whose title only partly matches above a movie with the exact title', () => {
    const l = RelevanceScoringService.score(list('Come Follow Me 2026 — Old Testament'), 'come follow');
    const m = RelevanceScoringService.score(movie('Come Follow'), 'come follow');
    expect(l).toBeGreaterThan(m);
  });

  it('ranks a list above a show for the same words', () => {
    const l = RelevanceScoringService.score(list('Come Follow Me 2026'), 'come follow me');
    const s = RelevanceScoringService.score(show('Come Follow Me'), 'come follow me');
    expect(l).toBeGreaterThan(s);
  });

  it('keeps an exact list title above a partial list title', () => {
    const exact = RelevanceScoringService.score(list('Parenting'), 'parenting');
    const partial = RelevanceScoringService.score(list('Parenting Videos Of 2026'), 'parenting');
    expect(exact).toBeGreaterThan(partial);
  });

  it('still drops a list that matches nothing', () => {
    expect(RelevanceScoringService.score(list('Parenting'), 'zebra')).toBe(0);
  });

  it('passes a list the adapter vouches for by keyword, whatever its title', () => {
    const l = list('Come Follow Me 2026', { match: { kind: 'listKeyword' } });
    expect(RelevanceScoringService.score(l, 'cfm')).toBeGreaterThan(
      RelevanceScoringService.score(movie('CFM'), 'cfm'));
  });

  it('ranks a list that only contains the words below a movie with that exact title', () => {
    const l = list('Bible', { match: { kind: 'listItem' } });
    expect(RelevanceScoringService.score(l, 'the star')).toBeGreaterThan(0);
    expect(RelevanceScoringService.score(l, 'the star')).toBeLessThan(
      RelevanceScoringService.score(movie('The Star'), 'the star'));
  });

  it('leaves a direct id match on top', () => {
    const id = { ...list('Parenting'), _idMatch: true };
    expect(RelevanceScoringService.score(id, 'x')).toBeGreaterThan(
      RelevanceScoringService.score(list('Parenting'), 'parenting'));
  });

  it('ranks this year\'s list above an ended one with the same title words', () => {
    const current = RelevanceScoringService.score(list('Come Follow Me 2026 — Old Testament'), 'come follow me');
    const ended = RelevanceScoringService.score(list('Come Follow Me 2025', { listEnded: true }), 'come follow me');
    expect(current).toBeGreaterThan(ended);
    expect(ended).toBeGreaterThan(0);
  });

  it('lowers an ended list found by keyword below a current one', () => {
    const current = RelevanceScoringService.score(list('X', { match: { kind: 'listKeyword' } }), 'cfm');
    const ended = RelevanceScoringService.score(list('Y', { match: { kind: 'listKeyword' }, listEnded: true }), 'cfm');
    expect(current).toBeGreaterThan(ended);
  });
});
