// A menu item's `show_when` rule hides it from both the listing and playable resolution.
import { describe, it, expect, vi } from 'vitest';

vi.mock('#system/utils/FileIO.mjs', () => ({
  dirExists: vi.fn(() => false),
  listEntries: vi.fn(() => []),
  fileExists: vi.fn(() => true),
  loadYaml: vi.fn(() => null),
  getStats: vi.fn(() => ({ mtimeMs: 1 })),
}));

const { ListAdapter } = await import('./ListAdapter.mjs');
const { normalizeListConfig } = await import('./ListConfigCodec.mjs');

const RAW = [
  { label: 'Always', input: 'app:party-games/always:x', action: 'Open' },
  { label: 'SaturdayOnly', input: 'app:party-games/sat:x', action: 'Open', show_when: { days: ['Saturday'] } },
  { label: 'SundayOnly', input: 'app:party-games/sun:x', action: 'Open', show_when: { days: ['Sunday'] } },
  { label: 'Christmas', input: 'app:party-games/xmas:x', action: 'Open', show_when: { season: 'christmas' } },
];

function makeAdapter(now) {
  const adapter = new ListAdapter({
    dataPath: '/fake/data',
    registry: {
      resolve: (input) => ({
        adapter: { source: 'app', resolvePlayables: async (id) => [{ id }] },
        localId: input.replace(/^app:/, ''),
      }),
    },
    mediaProgressMemory: null,
    configService: { getHouseholdTimezone: () => 'America/Los_Angeles' },
    now: () => now,
    logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
  });
  adapter._listCache.set('menus:x', { mtime: 1, data: normalizeListConfig({ items: RAW }, 'x') });
  return adapter;
}

const labels = (list) => list.children.map((c) => c.title ?? c.label).sort();

describe('ListAdapter — show_when', () => {
  it('on a Sunday in Christmas season hides the Saturday-only item', async () => {
    const list = await makeAdapter(new Date('2026-12-06T20:00:00Z')).getList('menu:x');
    expect(labels(list)).toEqual(['Always', 'Christmas', 'SundayOnly']);
  });

  it('on a Saturday hides the Sunday-only item', async () => {
    const list = await makeAdapter(new Date('2026-12-05T20:00:00Z')).getList('menu:x');
    expect(labels(list)).toEqual(['Always', 'Christmas', 'SaturdayOnly']);
  });

  it('outside the season hides the seasonal item', async () => {
    const list = await makeAdapter(new Date('2026-06-06T20:00:00Z')).getList('menu:x');
    expect(labels(list)).toEqual(['Always', 'SaturdayOnly']);
  });

  it('playable resolution omits hidden items too', async () => {
    const out = await makeAdapter(new Date('2026-12-06T20:00:00Z')).resolvePlayables('menu:x');
    const ids = out.map((p) => p.id).sort();
    expect(ids).toEqual(['app:party-games/always:x', 'app:party-games/sun:x', 'app:party-games/xmas:x']);
  });
});
