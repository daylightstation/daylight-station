/**
 * Phone copy for harvester health transitions
 * (__docs/reference/notifications/push-standard.md: names, local times, a tag).
 * Pure: the caller supplies the times, the household timezone and `now`.
 */
import { formatClockTime, formatDuration, formatStudyDay, pushData, titleCaseId } from './pushText.mjs';

const NAMES = {
  withings: 'Withings', strava: 'Strava', fitsync: 'FitnessSyncer', gcal: 'Google Calendar', gmail: 'Gmail',
  lastfm: 'Last.fm', todoist: 'Todoist', clickup: 'ClickUp', github: 'GitHub', reddit: 'Reddit',
  letterboxd: 'Letterboxd', goodreads: 'Goodreads', foursquare: 'Foursquare', buxfer: 'Buxfer',
  weather: 'Weather', shopping: 'Shopping', jamcorder: 'Jamcorder',
};
// One phone location entry per person: `location-<user>`, from the location gap watch.
const LOCATION_PREFIX = 'location-';
const isLocationSource = (serviceId) => String(serviceId ?? '').startsWith(LOCATION_PREFIX);

/**
 * The push name for a service id. A per-person location source reads
 * "Phone location for <name>": the given display name, else the username title-cased.
 */
export const harvesterDisplayName = (serviceId, subjectName = null) => {
  if (isLocationSource(serviceId)) {
    const person = subjectName || titleCaseId(String(serviceId).slice(LOCATION_PREFIX.length)) || 'someone';
    return `Phone location for ${person}`;
  }
  return NAMES[serviceId] || titleCaseId(serviceId) || 'A data source';
};

// Services with a reconnect button in Admin, Integrations.
const RECONNECTABLE = new Set(['withings']);

const DAY_MS = 24 * 60 * 60 * 1000;

// Raw provider errors are for logs; the phone gets a plain reason. Network and
// rate-limit causes win over an 'auth_failed' prefix that only says which call failed.
export function plainHarvestError(error) {
  const raw = String(error ?? '').trim();
  if (!raw) return 'an unexpected error';
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network|timeout/i.test(raw)) return 'service could not be reached';
  if (/\b429\b|rate limit/i.test(raw)) return 'rate limit reached';
  if (/client id|secret missing/i.test(raw)) return 'an unexpected error';
  if (/auth|refresh|token|\b401\b|\b403\b|sign-in|unauthori[sz]ed/i.test(raw)) return 'sign-in expired';
  return 'an unexpected error';
}

/**
 * '2026-10-20T06:00:00Z' → '2026-10-19' as the household's calendar reads it.
 * A bad instant or misconfigured zone returns null.
 */
export function localDay(iso, timezone) {
  const ms = Date.parse(iso ?? '');
  if (!Number.isFinite(ms)) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: timezone || undefined }).format(ms);
  } catch {
    return null;
  }
}

// Under a day: 'for 3 hr (last worked 9:00 AM)'. Longer: 'since Thu Oct 1'.
function sinceClause(lastSuccessAt, now, timezone) {
  if (!lastSuccessAt) return '';
  const elapsed = Date.parse(now) - Date.parse(lastSuccessAt);
  if (elapsed >= DAY_MS) {
    const day = formatStudyDay(localDay(lastSuccessAt, timezone));
    return day ? ` since ${day}` : '';
  }
  const span = formatDuration(elapsed);
  const clock = formatClockTime(lastSuccessAt, timezone);
  return span && clock ? ` for ${span} (last worked ${clock})` : '';
}

// 'Last point 3:12 PM.' today; 'Last point Thu Oct 1, 3:12 PM.' on an earlier day.
function lastPointClause(latestAt, now, timezone) {
  if (!latestAt) return 'No point in the last 2 days.';
  const clock = formatClockTime(latestAt, timezone);
  const day = localDay(latestAt, timezone);
  if (!clock || !day) return 'No recent point.';
  if (day === localDay(now, timezone)) return `Last point ${clock}.`;
  const dayText = formatStudyDay(day);
  return dayText ? `Last point ${dayText}, ${clock}.` : `Last point ${clock}.`;
}

/**
 * @param {Object} t
 * @param {string} t.serviceId
 * @param {'failing'|'stale'|'recovered'} t.status
 * @param {string} [t.error] - raw error; rendered through plainHarvestError
 * @param {string} [t.lastSuccessAt] - ISO
 * @param {string} [t.latestDate] - 'YYYY-MM-DD' of the newest entry
 * @param {string} [t.latestAt] - ISO instant of the newest entry (location sources)
 * @param {string} [t.subjectName] - the person a per-person source is about
 * @param {string} t.now - ISO
 * @param {string} [t.timezone]
 * @returns {{title: string, message: string, data: Object}}
 */
export function composeHarvesterHealthPush({ serviceId, status, error = null, lastSuccessAt = null, latestDate = null, latestAt = null, subjectName = null, now, timezone = null }) {
  const name = harvesterDisplayName(serviceId, subjectName);
  const data = pushData({
    tag: `harvester-health-${serviceId}`,
    channel: 'Household alerts',
    importance: status === 'recovered' ? 'low' : 'high',
    alertOnce: status === 'recovered',
  });

  if (isLocationSource(serviceId) && status === 'recovered') {
    return { title: `✅ ${name} is reporting again`, message: 'New points are coming in.', data };
  }
  if (isLocationSource(serviceId) && status === 'stale') {
    return { title: `⚠️ ${name} stopped reporting`, message: lastPointClause(latestAt, now, timezone), data };
  }

  if (status === 'recovered') return { title: `✅ ${name} syncing again`, message: `New ${name} data is coming in.`, data };

  if (status === 'stale') {
    const day = latestDate ? formatStudyDay(String(latestDate).slice(0, 10)) : null;
    return { title: `⚠️ No new ${name} data`, message: day ? `The newest entry is from ${day}.` : `${name} has sent nothing new.`, data };
  }

  const reason = plainHarvestError(error);
  const fix = reason === 'sign-in expired' && RECONNECTABLE.has(serviceId)
    ? ` Reconnect it in Admin, Integrations, ${name}.`
    : '';
  const since = sinceClause(lastSuccessAt, now, timezone);
  const lead = since ? `No sync${since}` : 'Syncing failed';
  return { title: `⚠️ ${name} stopped syncing`, message: `${lead}: ${reason}.${fix}`, data };
}
