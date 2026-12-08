/**
 * TagBinding: the parts of an NFC tag entry that say WHEN and FOR WHOM it fires and
 * what the phone shows, as opposed to what it does (action, target, content, ...).
 * Written for the phone's fixed stickers (bindings/nfc/stickers.yml), legal on any tag.
 *
 *   home            the room the sticker is in, for labels and logs; never the reader
 *   when            BindingConditions; outside it the tap is refused (CONDITION_NOT_MET)
 *   require         none | unlock | biometric: what the tap must prove (server-enforced)
 *   phone_response  PhoneResponse: what the phone shows when it fires
 *   variants        a list, first match wins: each has a `when` and overrides the tag's
 *                   own fields (action, target, scene, content, ...), its `require` and its
 *                   `phone_response`
 *
 * Pure. The raw YAML stays on the tag (`global`) so a note write round-trips it; the
 * parsed form is kept beside it.
 *
 * @module device-dispatch/domain/TagBinding
 */
import { ValidationError } from '#domains/core/errors/ValidationError.mjs';
import { parseWhen } from './services/BindingConditions.mjs';
import { parsePhoneResponse } from './PhoneResponse.mjs';

/** Tag keys that belong to the binding, never to intent params or reader overrides. */
export const BINDING_KEYS = Object.freeze(['home', 'when', 'variants', 'require', 'phone_response']);
export const REQUIREMENTS = Object.freeze(['none', 'unlock', 'biometric']);
/** Keys a variant may not set: they describe the sticker, not one of its outcomes. */
const NOT_IN_VARIANT = new Set(['home', 'variants', 'note', 'scanned_at', 'school_learner']);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const invalid = (where, message, code = 'INVALID_BINDING') => new ValidationError(`${where}: ${message}`, { code, field: where });

function parseRequire(value, where) {
  if (!REQUIREMENTS.includes(value)) throw invalid(where, `require must be one of ${REQUIREMENTS.join(', ')}`);
  return value;
}

function parseVariant(raw, where) {
  if (!isPlainObject(raw)) throw invalid(where, 'a variant must be a map with a `when`');
  if (raw.when === undefined) throw invalid(where, 'a variant needs a `when` (a variant without one would always win)');
  const out = { when: parseWhen(raw.when, where), fields: {} };
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'when') continue;
    if (NOT_IN_VARIANT.has(k)) throw invalid(where, `a variant cannot set ${k}`);
    if (k === 'require') { out.require = parseRequire(v, where); continue; }
    if (k === 'phone_response') { out.phoneResponse = parsePhoneResponse(v, where); continue; }
    if (isPlainObject(v)) throw invalid(where, `a variant's ${k} must be a value, not a map`);
    out.fields[k] = v;
  }
  Object.freeze(out.fields);
  return Object.freeze(out);
}

/**
 * The binding of one tag entry, or null when it declares none of BINDING_KEYS.
 * @param {Record<string, unknown>} entry - the raw tag entry
 * @param {string} where - names the tag in an error
 * @throws {ValidationError} INVALID_BINDING, INVALID_WHEN, INVALID_PHONE_RESPONSE
 */
export function parseTagBinding(entry, where) {
  if (!isPlainObject(entry) || !BINDING_KEYS.some((k) => entry[k] !== undefined)) return null;
  const out = { home: null, when: null, require: 'none', phoneResponse: null, variants: [] };
  if (entry.home !== undefined && entry.home !== null) {
    if (typeof entry.home !== 'string' || !entry.home.trim()) throw invalid(where, 'home must be a room id');
    out.home = entry.home.trim();
  }
  if (entry.when !== undefined) out.when = parseWhen(entry.when, where);
  if (entry.require !== undefined) out.require = parseRequire(entry.require, where);
  if (entry.phone_response !== undefined) out.phoneResponse = parsePhoneResponse(entry.phone_response, where);
  if (entry.variants !== undefined) {
    if (!Array.isArray(entry.variants)) throw invalid(where, 'variants must be a list');
    out.variants = entry.variants.map((v, i) => parseVariant(v, `${where} variant ${i + 1}`));
  }
  Object.freeze(out.variants);
  return Object.freeze(out);
}

export default parseTagBinding;
