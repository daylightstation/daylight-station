/**
 * YAML $ref resolution for household app configs.
 *
 * A config can hand a piece of policy to its own file, so that piece can be
 * edited and versioned on its own:
 *
 *   # media/config.yml
 *   continue_watching:
 *     $ref: continue-watching.yml
 *
 * The mapping is replaced by the referenced file's document. Only a mapping
 * whose ONLY key is `$ref` counts; a `$ref` beside other keys is left as
 * written, because merging the two would make it unclear which file owns a key.
 *
 * Every failure resolves to null with a warning instead of throwing: one bad
 * reference should cost the app that one setting, not the whole config load.
 */

import path from 'path';

const DEFAULT_MAX_DEPTH = 8;
const REF_PATTERN = /\.ya?ml$/i;

/**
 * @param {unknown} doc - a loaded YAML document
 * @param {{file: string, rootDir: string, readYaml: (p: string) => unknown, logger?: {warn?: Function}, maxDepth?: number}} opts
 *   `file`: absolute path doc was read from (refs resolve against its directory); `rootDir`: refs may not resolve outside it
 * @returns {unknown} doc with every `{ $ref: '<relative>.yml' }` mapping replaced by that file's (resolved) document
 */
export function resolveYamlRefs(doc, opts) {
  try {
    const { file, rootDir, readYaml, logger = console, maxDepth = DEFAULT_MAX_DEPTH } = opts ?? {};
    if (!file || !rootDir || typeof readYaml !== 'function') return doc;
    const ctx = { rootDir: path.resolve(rootDir), readYaml, logger, maxDepth };
    return walk(doc, path.resolve(file), [path.resolve(file)], ctx);
  } catch {
    return doc;
  }
}

function isRef(node) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  const keys = Object.keys(node);
  return keys.length === 1 && keys[0] === '$ref'
    && typeof node.$ref === 'string' && REF_PATTERN.test(node.$ref);
}

// `chain` holds the files on the current path from the root config down, so a
// file referenced twice by siblings is fine while a file referencing its own
// ancestor is a cycle.
function walk(node, file, chain, ctx) {
  if (Array.isArray(node)) return node.map(item => walk(item, file, chain, ctx));
  if (!node || typeof node !== 'object') return node;
  if (isRef(node)) return follow(node.$ref, file, chain, ctx);

  const out = {};
  for (const [key, value] of Object.entries(node)) out[key] = walk(value, file, chain, ctx);
  return out;
}

function follow(ref, file, chain, ctx) {
  const info = { file, ref };

  if (path.isAbsolute(ref)) return warn(ctx, 'config.ref.outside_root', info);
  const target = path.resolve(path.dirname(file), ref);
  const rel = path.relative(ctx.rootDir, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return warn(ctx, 'config.ref.outside_root', info);

  if (chain.includes(target)) return warn(ctx, 'config.ref.cycle', { ...info, chain });
  // The root config is chain[0], so chain.length is how many refs deep the
  // target would sit.
  if (chain.length > ctx.maxDepth) return warn(ctx, 'config.ref.too_deep', { ...info, maxDepth: ctx.maxDepth });

  let loaded;
  try {
    loaded = ctx.readYaml(target);
  } catch (err) {
    return warn(ctx, 'config.ref.unreadable', { ...info, error: err?.message });
  }
  if (loaded === null || loaded === undefined) return warn(ctx, 'config.ref.unreadable', info);

  return walk(loaded, target, [...chain, target], ctx);
}

function warn(ctx, event, data) {
  try {
    ctx.logger?.warn?.(event, data);
  } catch {
    // A logger that throws must not turn a bad reference into a failed load.
  }
  return null;
}
