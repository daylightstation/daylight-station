import express from 'express';

/**
 * The household itself, for any screen or device that needs it outside one app:
 *   GET /api/v1/household/roster   {users: [{id, name, group_label, birthyear}]}
 *
 * The roster is `household.yml → users` in household order, hydrated from each
 * profile (UserService.getHouseholdRoster), the one order every picker shows. A
 * face is /api/v1/static/img/users/<id>?w=<px>. An app that serves a subset
 * filters this list; it does not restate it.
 */
export function createHouseholdRouter({ userService }) {
  if (typeof userService?.getHouseholdRoster !== 'function') {
    throw new Error('createHouseholdRouter needs a userService with getHouseholdRoster');
  }
  const router = express.Router();
  router.get('/roster', (req, res, next) => {
    try { res.json({ users: userService.getHouseholdRoster() || [] }); } catch (err) { next(err); }
  });
  return router;
}
