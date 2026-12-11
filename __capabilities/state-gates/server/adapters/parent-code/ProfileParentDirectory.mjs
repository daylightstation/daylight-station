import { IParentDirectory } from '../../application/ports/IParentDirectory.mjs';

/** Roles that make a household member a parent (as `parentActor` and the arcade grants read them). */
export const PARENT_ROLES = Object.freeze(['parent', 'guardian']);

/**
 * A parent is a household member whose profile is the household's owner
 * (`type: owner`) or carries a parent role. Not a name, not an age: the same
 * profile facts the backend's parent actor is built from. A missing profile is
 * not a parent.
 */
export function isParentProfile(profile) {
  if (!profile || typeof profile !== 'object') return false;
  if (profile.type === 'owner') return true;
  const roles = Array.isArray(profile.roles) ? profile.roles : [];
  return roles.some((role) => PARENT_ROLES.includes(role));
}

export class ProfileParentDirectory extends IParentDirectory {
  #listUserIds; #getProfile;
  /**
   * @param {object} deps
   * @param {(householdId: string) => string[]} deps.listUserIds household members
   * @param {(userId: string) => object|null} deps.getProfile
   */
  constructor({ listUserIds, getProfile }) {
    super();
    if (typeof listUserIds !== 'function' || typeof getProfile !== 'function') {
      throw new TypeError('ProfileParentDirectory requires listUserIds and getProfile');
    }
    this.#listUserIds = listUserIds; this.#getProfile = getProfile;
  }

  async memberIds(householdId) {
    return ((await this.#listUserIds(householdId)) ?? []).map(String);
  }

  /** What a person is called on a card: their profile's household label or name, else the id. */
  async displayName(userId) {
    const profile = this.#getProfile(String(userId)) ?? {};
    return profile.group_label || profile.display_name || profile.name || String(userId);
  }

  async parentIds(householdId) {
    const ids = (await this.#listUserIds(householdId)) ?? [];
    return ids.map(String).filter((id) => isParentProfile(this.#getProfile(id)));
  }
}

export default ProfileParentDirectory;
