/** A person's remembered playback settings as YAML, one file per person. */
import path from 'node:path';
import { loadYamlSafe, saveYamlToPathAtomic, resolveYamlPath } from '#system/utils/FileIO.mjs';
import { InfrastructureError } from '#system/utils/errors/index.mjs';
import { IPlaybackPreferenceRepository } from '../../application/ports/IPlaybackPreferenceRepository.mjs';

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

  async findPreferences(personId) {
    const base = this.#fileBase(personId);
    return resolveYamlPath(base) ? (loadYamlSafe(base) ?? {}) : {};
  }

  async savePreferences(personId, preferences) {
    // Staged write + rename; saveYamlToPathAtomic creates the folder when it is missing.
    saveYamlToPathAtomic(`${this.#fileBase(personId)}.yml`, preferences ?? {});
  }
}

export default YamlPlaybackPreferenceDatastore;
