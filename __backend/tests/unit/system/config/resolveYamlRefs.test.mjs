import { promises as fs, readFileSync, existsSync } from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';
import { resolveYamlRefs, resolveAppConfigRefs } from '#system/config/resolveYamlRefs.mjs';

let rootDir;
let logger;
beforeEach(async () => {
  rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yamlrefs-'));
  logger = { warn: vi.fn() };
});
afterEach(async () => { await fs.rm(rootDir, { recursive: true, force: true }); });

const write = async (rel, body) => {
  const full = path.join(rootDir, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, body, 'utf8');
  return full;
};
const readYaml = (p) => (existsSync(p) ? yaml.load(readFileSync(p, 'utf8')) ?? null : null);
const resolve = (doc, rel, extra = {}) =>
  resolveYamlRefs(doc, { file: path.join(rootDir, rel), rootDir, readYaml, logger, ...extra });
const warned = (event) => logger.warn.mock.calls.filter(([e]) => e === event);

describe('resolveYamlRefs', () => {
  it('replaces a lone $ref mapping with the referenced document', async () => {
    await write('media/continue-watching.yml', 'rules:\n  - a\n  - b\n');
    const out = resolve({ continue_watching: { $ref: 'continue-watching.yml' } }, 'media/config.yml');
    expect(out).toEqual({ continue_watching: { rules: ['a', 'b'] } });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('accepts a .yaml extension', async () => {
    await write('media/x.yaml', 'k: 1\n');
    expect(resolve({ a: { $ref: 'x.yaml' } }, 'media/config.yml')).toEqual({ a: { k: 1 } });
  });

  it('leaves a $ref mapping with other keys alone (no merge)', async () => {
    await write('media/x.yml', 'k: 1\n');
    const doc = { a: { $ref: 'x.yml', extra: true } };
    expect(resolve(doc, 'media/config.yml')).toEqual({ a: { $ref: 'x.yml', extra: true } });
  });

  // A lone $ref is still a reference, just one that cannot be followed; a bare
  // `{ $ref }` handed to a consumer would be unreadable, so it becomes null.
  it('resolves a lone $ref that is not a .yml/.yaml string to null and warns', async () => {
    const doc = { a: { $ref: 'x.json' }, b: { $ref: 42 }, c: { $ref: 'noext' } };
    expect(resolve(doc, 'media/config.yml')).toEqual({ a: null, b: null, c: null });
    expect(warned('config.ref.invalid')).toHaveLength(3);
    expect(warned('config.ref.invalid')[0][1]).toMatchObject({ ref: 'x.json' });
  });

  it('keeps non-plain values such as Dates as the same object', () => {
    const when = new Date('2026-01-02T00:00:00Z');
    const out = resolve({ start: when, list: [when] }, 'media/config.yml');
    expect(out.start).toBe(when);
    expect(out.list[0]).toBe(when);
  });

  it('keeps a YAML key named __proto__ as an own property', () => {
    const doc = yaml.load('__proto__:\n  x: 1\nother: 2\n');
    const out = resolve(doc, 'media/config.yml');
    expect(Object.prototype.hasOwnProperty.call(out, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(out, '__proto__').value).toEqual({ x: 1 });
    expect(out.other).toBe(2);
  });

  it('resolves an in-root file whose name starts with two dots', async () => {
    // At the root, so its path relative to rootDir is `..odd.yml` itself.
    await write('..odd.yml', 'v: 3\n');
    expect(resolve({ a: { $ref: '../..odd.yml' } }, 'media/config.yml')).toEqual({ a: { v: 3 } });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('resolves nested refs against the nested file\'s own directory', async () => {
    await write('media/policy/outer.yml', 'inner:\n  $ref: parts/inner.yml\n');
    await write('media/policy/parts/inner.yml', 'deep: true\n');
    const out = resolve({ p: { $ref: 'policy/outer.yml' } }, 'media/config.yml');
    expect(out).toEqual({ p: { inner: { deep: true } } });
  });

  it('allows ../ refs that stay inside rootDir', async () => {
    await write('shared/common.yml', 'v: 2\n');
    expect(resolve({ c: { $ref: '../shared/common.yml' } }, 'media/config.yml')).toEqual({ c: { v: 2 } });
  });

  it('refuses a ref that escapes rootDir', async () => {
    const out = resolve({ c: { $ref: '../../outside.yml' } }, 'media/config.yml');
    expect(out).toEqual({ c: null });
    expect(warned('config.ref.outside_root')).toHaveLength(1);
    expect(warned('config.ref.outside_root')[0][1]).toMatchObject({ ref: '../../outside.yml' });
  });

  it('refuses an absolute ref', async () => {
    const abs = await write('media/abs.yml', 'v: 1\n');
    const out = resolve({ c: { $ref: abs } }, 'media/config.yml');
    expect(out).toEqual({ c: null });
    expect(warned('config.ref.outside_root')).toHaveLength(1);
  });

  it('resolves a missing target to null and warns', () => {
    const out = resolve({ c: { $ref: 'nope.yml' } }, 'media/config.yml');
    expect(out).toEqual({ c: null });
    expect(warned('config.ref.unreadable')).toHaveLength(1);
  });

  it('resolves a target whose reader throws to null and warns', () => {
    const out = resolve({ c: { $ref: 'x.yml' } }, 'media/config.yml', {
      readYaml: () => { throw new Error('bad yaml'); },
    });
    expect(out).toEqual({ c: null });
    expect(warned('config.ref.unreadable')).toHaveLength(1);
  });

  it('breaks a cycle with null and warns', async () => {
    await write('media/a.yml', 'b:\n  $ref: b.yml\n');
    await write('media/b.yml', 'a:\n  $ref: a.yml\n');
    const out = resolve({ start: { $ref: 'a.yml' } }, 'media/config.yml');
    expect(out).toEqual({ start: { b: { a: null } } });
    expect(warned('config.ref.cycle')).toHaveLength(1);
  });

  it('treats a ref back to the referring file itself as a cycle', async () => {
    const out = resolve({ self: { $ref: 'config.yml' } }, 'media/config.yml');
    expect(out).toEqual({ self: null });
    expect(warned('config.ref.cycle')).toHaveLength(1);
  });

  it('allows the same file to be referenced twice from siblings (not a cycle)', async () => {
    await write('media/x.yml', 'v: 1\n');
    const out = resolve({ a: { $ref: 'x.yml' }, b: { $ref: 'x.yml' } }, 'media/config.yml');
    expect(out).toEqual({ a: { v: 1 }, b: { v: 1 } });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('stops past maxDepth with null and warns', async () => {
    await write('media/d1.yml', 'n:\n  $ref: d2.yml\n');
    await write('media/d2.yml', 'n:\n  $ref: d3.yml\n');
    await write('media/d3.yml', 'leaf: 1\n');
    const out = resolve({ n: { $ref: 'd1.yml' } }, 'media/config.yml', { maxDepth: 2 });
    expect(out).toEqual({ n: { n: { n: null } } });
    expect(warned('config.ref.too_deep')).toHaveLength(1);
  });

  it('walks arrays and nested mappings', async () => {
    await write('media/item.yml', 'id: 7\n');
    const out = resolve({ list: [1, { $ref: 'item.yml' }, { deeper: { $ref: 'item.yml' } }] }, 'media/config.yml');
    expect(out).toEqual({ list: [1, { id: 7 }, { deeper: { id: 7 } }] });
  });

  it('returns scalars unchanged', () => {
    expect(resolve('hello', 'media/config.yml')).toBe('hello');
    expect(resolve(3, 'media/config.yml')).toBe(3);
    expect(resolve(null, 'media/config.yml')).toBe(null);
    expect(resolve(undefined, 'media/config.yml')).toBe(undefined);
  });

  it('never mutates its input', async () => {
    await write('media/x.yml', 'v: 1\n');
    const doc = { a: { $ref: 'x.yml' }, list: [{ $ref: 'x.yml' }] };
    const snapshot = structuredClone(doc);
    resolve(doc, 'media/config.yml');
    expect(doc).toEqual(snapshot);
  });

  it('never throws, even with a logger that throws or no logger at all', () => {
    const doc = { c: { $ref: 'nope.yml' } };
    expect(() => resolve(doc, 'media/config.yml', { logger: { warn: () => { throw new Error('x'); } } })).not.toThrow();
    expect(() => resolve(doc, 'media/config.yml', { logger: undefined })).not.toThrow();
    expect(() => resolveYamlRefs(doc, undefined)).not.toThrow();
  });

  describe('resolveAppConfigRefs', () => {
    it('resolves refs with the household folder as the root', async () => {
      await write('media/x.yml', 'v: 1\n');
      const file = path.join(rootDir, 'media/config.yml');
      const out = resolveAppConfigRefs(
        { a: { $ref: 'x.yml' }, b: { $ref: '../../escape.yml' } },
        { file, householdDir: rootDir, readYaml, logger },
      );
      expect(out).toEqual({ a: { v: 1 }, b: null });
      expect(warned('config.ref.outside_root')).toHaveLength(1);
    });
  });
});
