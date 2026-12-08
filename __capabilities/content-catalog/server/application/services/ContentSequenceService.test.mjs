import { describe, it, expect } from 'vitest';
import { ContentSequenceService } from './ContentSequenceService.mjs';

/** A registry with the one method this service uses: resolve(contentId) -> { adapter, localId }. */
function registryOf(adapters) {
  return {
    resolve(contentId) {
      const [source, ...rest] = contentId.split(':');
      const adapter = adapters[source];
      return adapter ? { adapter, localId: rest.join(':') } : null;
    },
  };
}

const ordered = {
  async getSequence(localId) {
    return { title: `Ordered ${localId}`, ids: ['ord:3', 'ord:1', 'ord:2'] };
  },
};

const listable = {
  getCapabilities: (item) => (item?.itemType === 'container' ? ['listable'] : ['playable']),
  async getItem(localId) {
    return { id: `lst:${localId}`, title: 'A folder', itemType: localId.startsWith('folder') ? 'container' : 'leaf' };
  },
  async getList() {
    return [{ id: 'lst:b' }, { id: 'lst:a' }, { title: 'no id' }, { id: 'lst:c' }];
  },
};

const contextual = {
  acceptsListContext: true,
  getCapabilities: () => ['listable'],
  async getItem() {
    return { title: 'Mine' };
  },
  async getList(localId, context) {
    return { items: [{ id: `ctx:${context.viewer}` }] };
  },
};

const plain = {
  async getItem() {
    return { title: 'Single' };
  },
};

const service = new ContentSequenceService({
  registry: registryOf({ ord: ordered, lst: listable, ctx: contextual, one: plain }),
});

const failureCode = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error.code;
  }
  return null;
};

describe('ContentSequenceService.sequence', () => {
  it('uses a source that offers its own order', async () => {
    expect(await service.sequence({ contentId: 'ord:season-1' }))
      .toEqual({ ids: ['ord:3', 'ord:1', 'ord:2'], title: 'Ordered season-1' });
  });
  it('falls back to the list order of a listable item', async () => {
    expect(await service.sequence({ contentId: 'lst:folder-1' }))
      .toEqual({ ids: ['lst:b', 'lst:a', 'lst:c'], title: 'A folder' });
  });
  it('passes the viewer to a source that accepts list context, and reads an items page', async () => {
    expect(await service.sequence({ contentId: 'ctx:x', viewer: 'person-1' }))
      .toEqual({ ids: ['ctx:person-1'], title: 'Mine' });
  });
  it('refuses an item that cannot be played in order', async () => {
    expect(await failureCode(service.sequence({ contentId: 'one:thing' }))).toBe('not_sequenceable');
    expect(await failureCode(service.sequence({ contentId: 'lst:leaf-1' }))).toBe('not_sequenceable');
    expect(await failureCode(service.sequence({ contentId: 'nowhere:1' }))).toBe('not_sequenceable');
  });
});
