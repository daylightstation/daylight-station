/**
 * The identity a launch reference carries for a plan. A weekly plan's id is
 * unique in the household. A written list's id (`occ-<date>`) is unique only
 * in its series, so a launch names it with its series: `<seriesId>.occ-<date>`.
 */
const WRITTEN_LIST_ID = /^occ-\d{4}-\d\d-\d\d$/;
const QUALIFIED = /^(.+)\.(occ-\d{4}-\d\d-\d\d)$/;
// The launch reference codec accepts ids of up to 128 characters.
const MAX_ID_LENGTH = 128;

export function isWrittenListId(planId) {
  return typeof planId === 'string' && WRITTEN_LIST_ID.test(planId);
}

/** The id a launch reference uses for `plan`, or null when it would be too long to encode. */
export function launchPlanId(plan) {
  if (plan.schema !== 'agenda-plan/v2') {
    return plan.plan_id;
  }
  const qualified = `${plan.series_id}.${plan.plan_id}`;
  return qualified.length <= MAX_ID_LENGTH ? qualified : null;
}

/** { seriesId, planId } for a series-qualified written-list id, else null. */
export function parseLaunchPlanId(id) {
  const match = typeof id === 'string' ? QUALIFIED.exec(id) : null;
  if (!match) {
    return null;
  }
  return { seriesId: match[1], planId: match[2] };
}
