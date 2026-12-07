import { describe, expect, it } from 'vitest';
import { validateEmbeddedList } from './embedded-list-validation.mjs';
import { ListConfigCodec } from './adapters/providers/list/ListConfigCodec.mjs';

const listWith = (item, section = {}) => ({ sections: [{ ...section, items: [{ label: 'A', play: { contentId: 'plex:1' }, ...item }] }] });

describe('embedded list show_when validation', () => {
  it('accepts days and season rules on items', () => {
    expect(() => validateEmbeddedList(listWith({ show_when: { days: ['Sunday'] } }))).not.toThrow();
    expect(() => validateEmbeddedList(listWith({ show_when: { season: 'christmas' } }))).not.toThrow();
  });
  it('accepts show_when on a section', () => {
    expect(() => validateEmbeddedList(listWith({}, { show_when: { days: ['Sunday'] } }))).not.toThrow();
  });
  it.each([5, 'sunday', ['days'], null])('rejects non-object show_when %j', bad => {
    expect(() => validateEmbeddedList(listWith({ show_when: bad }))).toThrow(/show_when/);
  });
  it('rejects unknown keys', () => {
    expect(() => validateEmbeddedList(listWith({ show_when: { foo: 1 } }))).toThrow(/show_when/);
    expect(() => validateEmbeddedList(listWith({}, { show_when: { foo: 1 } }))).toThrow(/show_when/);
  });
});

describe('codec keeps show_when', () => {
  const rule = { days: ['Sunday'], season: 'christmas' };
  it.each([
    ['legacy input item', { label: 'A', input: 'plex:1', show_when: rule }],
    ['canonical action item', { label: 'A', play: { contentId: 'plex:1' }, show_when: rule }],
  ])('normalize -> serialize keeps it for %s', (_n, item) => {
    const out = ListConfigCodec.serializeListConfig(ListConfigCodec.normalizeListConfig({ sections: [{ items: [item] }] }, 'f'));
    const first = (Array.isArray(out) ? out : out.items ?? out.sections[0].items)[0];
    expect(first.show_when).toEqual(rule);
  });
});
