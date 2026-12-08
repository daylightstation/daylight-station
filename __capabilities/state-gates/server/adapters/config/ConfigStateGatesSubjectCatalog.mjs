/** Translate the existing household configuration vocabulary into SubjectRefs. */
export class ConfigStateGatesSubjectCatalog {
  #configService;
  constructor({ configService }) {
    if (!configService) throw new Error('ConfigStateGatesSubjectCatalog requires configService');
    this.#configService = configService;
  }

  async load(householdId) {
    const learners = (this.#configService.getHouseholdUsers(householdId) ?? []).map(value => ({
      kind: 'learner',
      id: typeof value === 'string' ? value : value.id ?? value.username ?? value.name,
    })).filter(value => value.id);
    const deviceValues = this.#configService.getHouseholdDevices(householdId)?.devices ?? {};
    const devices = Object.keys(deviceValues).map(id => ({ kind: 'device', id }));
    // A room is a NAME. `location` is also a device's location-sharing setting
    // (the phone's `location: {users: [...]}`); an object there is not a room,
    // and one subject without an id fails every State Gates write.
    const roomName = value => [value?.room, value?.location]
      .find(candidate => typeof candidate === 'string' && candidate.trim())?.trim();
    const rooms = [...new Set(Object.values(deviceValues).map(roomName).filter(Boolean))]
      .map(id => ({ kind: 'room', id }));
    return [{ kind: 'household', id: householdId }, ...learners, ...devices, ...rooms];
  }
}

export default ConfigStateGatesSubjectCatalog;
