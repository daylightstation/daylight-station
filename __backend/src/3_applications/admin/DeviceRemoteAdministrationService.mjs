import {
  InvalidInputError,
} from '#apps/common/errors/SemanticErrors.mjs';

const NO_PARAMS = Object.freeze({});
const PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+$/;
const LOCALE_RE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z]{2})?$/;

function onlyParams(params, allowed, normalize = () => NO_PARAMS) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw invalid('action parameters must be an object', 'params');
  }
  const unexpected = Object.keys(params).find(key => !allowed.includes(key));
  if (unexpected) throw invalid(`Unexpected action parameter: ${unexpected}`, unexpected);
  return normalize(params);
}

const noParams = params => onlyParams(params, []);

const ACTIONS = Object.freeze({
  'screen-on': noParams,
  'screen-off': noParams,
  'set-brightness': params => onlyParams(params, ['level'], value => ({
    level: integer(value.level, 'level', 0, 255),
  })),
  'load-start-url': noParams,
  'load-url': params => onlyParams(params, ['url'], value => ({ url: webUrl(value.url, 'url') })),
  refresh: noParams,
  'reset-webview': noParams,
  foreground: noParams,
  'restart-app': noParams,
  'kiosk-lock': noParams,
  'kiosk-unlock': noParams,
  'maintenance-enable': noParams,
  'maintenance-disable': noParams,
  'overlay-message': params => onlyParams(params, ['text'], value => ({
    text: limitedText(value.text, 'text', { allowEmpty: true }),
  })),
  'set-volume': params => onlyParams(params, ['level'], value => ({
    level: integer(value.level, 'level', 0, 100),
  })),
  speak: params => onlyParams(params, ['text', 'locale'], value => {
    const normalized = { text: limitedText(value.text, 'text') };
    if (value.locale !== undefined && value.locale !== '') {
      if (typeof value.locale !== 'string' || !LOCALE_RE.test(value.locale)) {
        throw invalid('locale must look like en or en-US', 'locale');
      }
      normalized.locale = value.locale.replace('_', '-');
    }
    return normalized;
  }),
  'launch-app': params => onlyParams(params, ['package'], value => {
    const packageName = limitedText(value.package, 'package', { max: 255 });
    if (!PACKAGE_RE.test(packageName)) {
      throw invalid('package must be a valid Android package name', 'package');
    }
    return { package: packageName };
  }),
  reboot: noParams,
  'owner-release': noParams,
  'owner-resume': noParams,
});

/**
 * Value checks for a setting whose type the device declares. They only make
 * the value the declared type; what the value means is the device's to judge.
 */
const TYPED_SETTING_NORMALIZERS = Object.freeze({
  boolean: value => boolean(value, 'value'),
  number: (value) => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof number !== 'number' || !Number.isFinite(number)) throw invalid('value must be a number', 'value');
    return number;
  },
  // No range: what a sensible value is belongs to the device, which rejects
  // one it does not accept.
  integer: (value) => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (!Number.isInteger(number)) throw invalid('value must be a whole number', 'value');
    return number;
  },
  string: value => limitedText(value, 'value', { allowEmpty: true, max: 2048 }),
});

/**
 * Settings of a self-describing device that are listed and never editable
 * from the Admin console, whatever their type. Each one widens what the device
 * will do or who may drive it: the debug switches (remote exec among them),
 * the origins and start URL that receive the page bridge, the control API's
 * own settings, and the lockdown policy. They are changed on the device.
 */
const PROTECTED_TYPED_SETTING_PREFIXES = Object.freeze(['debug.', 'control.', 'lockdown.']);
const PROTECTED_TYPED_SETTING_KEYS = new Set(['webview.bridgeOrigins', 'webview.startUrl']);

function isProtectedTypedSetting(key) {
  return PROTECTED_TYPED_SETTING_KEYS.has(key)
    || PROTECTED_TYPED_SETTING_PREFIXES.some(prefix => key.startsWith(prefix));
}

/** The console has one numeric control; an integer setting is shown as a number. */
const consoleType = type => (type === 'integer' ? 'number' : type);

function invalid(message, field) {
  return new InvalidInputError(message, { code: 'INVALID_REMOTE_DEVICE_INPUT', context: { field } });
}

function integer(value, field, min, max) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(number) || number < min || number > max) {
    throw invalid(`${field} must be an integer from ${min} to ${max}`, field);
  }
  return number;
}

function boolean(value, field) {
  if (typeof value !== 'boolean') throw invalid(`${field} must be a boolean`, field);
  return value;
}

function limitedText(value, field, { allowEmpty = false, max = 500 } = {}) {
  if (typeof value !== 'string') throw invalid(`${field} must be a string`, field);
  const text = value.trim();
  if (!allowEmpty && !text) throw invalid(`${field} is required`, field);
  if (text.length > max) throw invalid(`${field} must be ${max} characters or fewer`, field);
  return text;
}

function webUrl(value, field) {
  const text = limitedText(value, field, { max: 2048 });
  let parsed;
  try { parsed = new URL(text); }
  catch { throw invalid(`${field} must be an absolute HTTP(S) URL`, field); }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw invalid(`${field} must be an absolute HTTP(S) URL`, field);
  }
  return parsed.toString();
}

function isSensitiveSetting(key) {
  return /(password|secret|token|credential)/i.test(key);
}

function displayType(value) {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (value === null) return 'null';
  return 'string';
}

/**
 * Safe administration use cases for a registered remote display.
 */
export class DeviceRemoteAdministrationService {
  #gateway;
  #logger;

  constructor({ gateway, logger = console } = {}) {
    if (!gateway) throw new Error('DeviceRemoteAdministrationService requires gateway');
    this.#gateway = gateway;
    this.#logger = logger;
  }

  async getStatus(deviceId) {
    const result = (await this.#gateway.readStatus(deviceId)) ?? {};
    return {
      ok: true,
      ...result,
      capabilities: { actions: Object.keys(ACTIONS) },
      fetchedAt: new Date().toISOString(),
    };
  }

  async getScreenshot(deviceId) {
    return this.#gateway.captureScreenshot(deviceId);
  }

  /**
   * The settings the device describes itself (key, type, value). The device
   * rejects unknown keys and wrong types itself, so every setting it lists may
   * be edited, except credential-like keys, protected keys, and types this
   * console has no control for.
   */
  async getSettings(deviceId) {
    const typed = await this.#typedSettings(deviceId);
    const settings = typed
      .slice()
      .sort((left, right) => left.key.localeCompare(right.key))
      .map(({ key, type, value }) => {
        const sensitive = isSensitiveSetting(key);
        const editableType = Object.hasOwn(TYPED_SETTING_NORMALIZERS, type);
        return {
          key,
          type: editableType ? consoleType(type) : displayType(value),
          value: sensitive ? null : value,
          editable: editableType && !sensitive && !isProtectedTypedSetting(key),
          sensitive,
        };
      });
    return { ok: true, settings, fetchedAt: new Date().toISOString() };
  }

  async #typedSettings(deviceId) {
    const typed = await this.#gateway.readTypedSettings(deviceId);
    return Array.isArray(typed) ? typed : [];
  }

  async performAction(deviceId, action, params = {}) {
    const normalize = ACTIONS[action];
    if (!normalize) throw invalid(`Unsupported device action: ${action}`, 'action');
    const normalized = normalize(params ?? {});
    const startedAt = Date.now();
    try {
      const result = await this.#gateway.executeAction(deviceId, action, normalized);
      this.#logger.info?.('admin.deviceRemote.action.completed', {
        deviceId,
        action,
        ok: true,
        durationMs: Date.now() - startedAt,
      });
      return { ok: true, action, result, fetchedAt: new Date().toISOString() };
    } catch (error) {
      this.#logger.warn?.('admin.deviceRemote.action.failed', {
        deviceId,
        action,
        code: error?.code,
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
  }

  async updateSetting(deviceId, key, value) {
    const notEditable = () => invalid(`Setting is not editable from the Admin console: ${key}`, 'key');
    if (isSensitiveSetting(key)) throw notEditable();

    // Only a gateway failure is passed on; any other failure to read the
    // device's settings (an unreadable device list, say) refuses the key.
    let typed;
    try {
      typed = await this.#typedSettings(deviceId);
    } catch (error) {
      if (error?.name === 'DeviceRemoteGatewayError') throw error;
      throw notEditable();
    }
    const listed = typed.find(setting => setting.key === key);
    const normalize = listed ? TYPED_SETTING_NORMALIZERS[listed.type] : null;
    if (!listed || !normalize || isProtectedTypedSetting(key)) throw notEditable();
    const normalized = normalize(value);
    const startedAt = Date.now();
    try {
      await this.#gateway.writeSetting(deviceId, key, normalized);
      this.#logger.info?.('admin.deviceRemote.setting.completed', {
        deviceId,
        key,
        ok: true,
        durationMs: Date.now() - startedAt,
      });
      return {
        ok: true,
        setting: { key, type: consoleType(listed.type), value: normalized, editable: true, sensitive: false },
        fetchedAt: new Date().toISOString(),
      };
    } catch (error) {
      this.#logger.warn?.('admin.deviceRemote.setting.failed', {
        deviceId,
        key,
        code: error?.code,
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
  }
}

export default DeviceRemoteAdministrationService;
