/** A person's remembered playback settings as YAML, one file per person. */
import path from 'node:path';
import { loadYaml, saveYamlToPathAtomic } from '#system/utils/FileIO.mjs';
import { InfrastructureError } from '#system/utils/errors/index.mjs';
import { IPlaybackPreferenceRepository } from '../../application/ports/IPlaybackPreferenceRepository.mjs';
import { withoutUnsafeKeys } from '../../domain/settings/safeKeys.mjs';

const PERSON = /^[a-zA-Z0-9_-]{1,64}$/;

export class YamlPlaybackPreferenceDatastore extends IPlaybackPreferenceRepository {
  #basePath;

  /**
   * @param {object} config
   * @param {string} config.basePath - the preferences folder, e.g. `<householdDir>/playback/preferences`
   */
  constructor({ basePath } = {}) {
    super();
    if (!basePath) {
      throw new InfrastructureError('YamlPlaybackPreferenceDatastore requires basePath', {
        code: 'MISSING_DEPENDENCY', dependency: 'basePath',
      });
    }
    this.#basePath = basePath;
  }

  #fileBase(personId) {
    if (!PERSON.test(String(personId))) {
      throw new InfrastructureError('invalid person id for preferences', { code: 'INVALID_KEY', personId });
    }
    return path.join(this.#basePath, String(personId));
  }

  /**
   * A missing or empty file is "nothing remembered" ({}). A file that exists but does not parse
   * to a mapping throws CORRUPT_PREFERENCES, so a later save never overwrites it unseen.
   */
  async findPreferences(personId) {
    const base = this.#fileBase(personId);
    let doc;
    try {
      // loadYaml (not loadYamlSafe): it answers null only when the file is absent and throws on bad YAML.
      doc = loadYaml(base);
    } catch (error) {
      if (error?.name !== 'YAMLException') throw error;
      throw new InfrastructureError('playback preferences file cannot be parsed', {
        code: 'CORRUPT_PREFERENCES', personId: String(personId), reason: error.message,
      });
    }
    if (doc == null) return {};
    if (typeof doc !== 'object' || Array.isArray(doc)) {
      throw new InfrastructureError('playback preferences file is not a mapping', {
        code: 'CORRUPT_PREFERENCES', personId: String(personId), reason: `top level is ${Array.isArray(doc) ? 'a list' : typeof doc}`,
      });
    }
    return withoutUnsafeKeys(doc);
  }

  async savePreferences(personId, preferences) {
    // Staged write + rename; saveYamlToPathAtomic creates the folder when it is missing.
    saveYamlToPathAtomic(`${this.#fileBase(personId)}.yml`, preferences ?? {});
  }
}

export default YamlPlaybackPreferenceDatastore;
