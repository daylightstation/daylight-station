import { describe, it, expect, vi } from 'vitest';

vi.mock('#system/utils/FileIO.mjs', () => ({
  dirExists: vi.fn(() => false),
  listEntries: vi.fn(() => []),
  fileExists: vi.fn(() => false),
  loadYaml: vi.fn(() => null),
  getStats: vi.fn(() => null),
}));

const { ListAdapter } = await import('./ListAdapter.mjs');

describe('ListAdapter presence', () => {
  it('reports missing lists: lists are household files, so null means there is no such list', async () => {
    const adapter = new ListAdapter({
      dataPath: '/fake/data', registry: null, mediaProgressMemory: null,
      logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    });
    expect(adapter.reportsMissing).toBe(true);
    expect(await adapter.getItem('menu:nothing-here', { strict: true })).toBeNull();
  });
});
