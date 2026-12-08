/**
 * YamlPlaceRepository: IPlaceRepository as one household YAML file
 * (`household/location/places.yml`):
 *
 *   revision: 3
 *   places:
 *     home: {name: Home, kind: home, lat: ..., lng: ..., radiusM: 150, geofence: true,
 *            users: null, updatedAt: ..., version: 2, mirror: {<user>: '<store id>'}}
 *   retired: {<user>: ['<store id>']}
 *
 * Read with `loadYaml` (absent is empty; unreadable or corrupt throws) and written
 * with `saveYamlToPathAtomic`. The path comes from the household data service.
 *
 * @module location/adapters/YamlPlaceRepository
 */
import { loadYaml, saveYamlToPathAtomic } from '#system/utils/FileIO.mjs';
import { IPlaceRepository } from '../application/ports/IPlaceRepository.mjs';
import { createPlace } from '../domain/Place.mjs';

export class YamlPlaceRepository extends IPlaceRepository {
  #basePath;

  /** @param {{basePath: () => string}} deps - the file's path without extension */
  constructor({ basePath }) {
    super();
    if (typeof basePath !== 'function') throw new TypeError('YamlPlaceRepository requires basePath');
    this.#basePath = basePath;
  }

  load() {
    const document = loadYaml(this.#basePath());
    if (document == null) return { revision: 0, places: [], retired: {} };
    if (typeof document !== 'object' || Array.isArray(document)) throw new Error('Location places file is not a mapping');
    const places = Object.entries(document.places ?? {}).map(([id, record]) => createPlace({
      id, name: record?.name, kind: record?.kind, lat: record?.lat, lng: record?.lng, radiusM: record?.radiusM,
      geofence: record?.geofence === true, users: Array.isArray(record?.users) ? record.users : null,
      updatedAt: record?.updatedAt ?? null, version: Number.isSafeInteger(record?.version) ? record.version : 1,
      mirror: record?.mirror && typeof record.mirror === 'object' ? record.mirror : {},
    }));
    const retired = {};
    for (const [user, ids] of Object.entries(document.retired ?? {})) {
      if (Array.isArray(ids) && ids.length) retired[user] = ids.map(String);
    }
    return { revision: Number.isSafeInteger(document.revision) ? document.revision : 0, places, retired };
  }

  save({ revision, places, retired }) {
    const byId = {};
    for (const { id, ...record } of places) byId[id] = { ...record, mirror: { ...record.mirror } };
    const keptRetired = Object.fromEntries(Object.entries(retired ?? {}).filter(([, ids]) => ids?.length));
    saveYamlToPathAtomic(`${this.#basePath()}.yml`, { revision, places: byId, retired: keptRetired });
  }
}

export default YamlPlaceRepository;
