/**
 * IParentPhoneEnrolments as one household YAML file
 * (`household/state/state-gates/parent-phones.yml`):
 * `{parents: {<userId>: [{deviceId, keyId, enrolledAt}]}}`. Ids only: no key
 * material, no codes. Absent is empty; written atomically.
 */
import { fileExists, readYamlFromPath, saveYamlToPathAtomic } from '#system/utils/FileIO.mjs';
import { IParentPhoneEnrolments } from '../../application/ports/IParentPhoneEnrolments.mjs';

const ID = /^[A-Za-z0-9_.:-]{1,128}$/;

export class YamlParentPhoneEnrolments extends IParentPhoneEnrolments {
  #path;

  /** @param {{path: (householdId: string) => string}} deps - the file's full path, with .yml */
  constructor({ path }) {
    super();
    if (typeof path !== 'function') throw new TypeError('YamlParentPhoneEnrolments requires path');
    this.#path = path;
  }

  #read(householdId) {
    const path = this.#path(householdId);
    const document = fileExists(path) ? readYamlFromPath(path) : null;
    const parents = document?.parents;
    return parents && typeof parents === 'object' && !Array.isArray(parents) ? parents : {};
  }

  async list(householdId, subjectId) {
    const rows = this.#read(householdId)[subjectId];
    return Array.isArray(rows)
      ? rows.filter((r) => r && ID.test(String(r.deviceId)) && ID.test(String(r.keyId)))
        .map((r) => ({ deviceId: String(r.deviceId), keyId: String(r.keyId), enrolledAt: Number(r.enrolledAt) || 0 }))
      : [];
  }

  async add(householdId, { subjectId, deviceId, keyId, enrolledAt }) {
    if (![subjectId, deviceId, keyId].every((v) => typeof v === 'string' && ID.test(v))) throw new TypeError('enrolment ids are invalid');
    const parents = this.#read(householdId);
    const rows = (Array.isArray(parents[subjectId]) ? parents[subjectId] : []).filter((r) => r?.deviceId !== deviceId);
    parents[subjectId] = [...rows, { deviceId, keyId, enrolledAt }];
    saveYamlToPathAtomic(this.#path(householdId), { parents });
  }
}

export default YamlParentPhoneEnrolments;
