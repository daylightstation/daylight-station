import { daylightApiResponse } from '../../../../../frontend/src/lib/api.mjs';

const encode = (value) => encodeURIComponent(value);
const base = '/api/v1/admin/content/agendas';

export function createAgendaClient(fetcher) {
  async function request(path, { method = 'GET', body, etag, signal, keepalive = false } = {}) {
    // Injected fetch adapters historically receive the route relative to the origin.
    const send = fetcher && ((_url, init) => fetcher(path, init));
    const response = await daylightApiResponse(path, {
      method, data: body, ifMatch: etag, signal, keepalive, withContentType: body !== undefined,
    }, send);
    const document = await response.json();
    if (!response.ok) {
      const error = new Error(document.message || 'Request failed');
      throw Object.assign(error, document, { status: response.status });
    }
    return { document, etag: response.headers.get('ETag') };
  }
  const seriesPath = (id) => `${base}/${encode(id)}`;
  const planPath = (id, planId) => `${seriesPath(id)}/plans/${encode(planId)}`;
  const peoplePath = '/api/v1/admin/people';
  const query = (values) => {
    const entries = Object.entries(values).filter(([, value]) => value !== undefined && value !== null);
    if (!entries.length) {
      return '';
    }
    return `?${new URLSearchParams(entries).toString()}`;
  };
  // A program series: the table over meeting dates, its commands, undo and journal.
  const program = {
    table: (id, { from, count, signal } = {}) => {
      const path = `${seriesPath(id)}/table${query({ from, count })}`;
      return request(path, { signal });
    },
    commands: (id, commands, { keepalive = false } = {}) => request(`${seriesPath(id)}/commands`, {
      method: 'POST',
      body: { commands },
      keepalive,
    }),
    undo: (id, opId, undoOpId, { keepalive = false } = {}) => {
      const path = `${seriesPath(id)}/commands/${encode(opId)}/undo`;
      return request(path, { method: 'POST', body: { op_id: undoOpId }, keepalive });
    },
    journal: (id, { date, signal } = {}) => request(`${seriesPath(id)}/journal${query({ date })}`, { signal }),
    checkRule: (id, within) => request(`${seriesPath(id)}/rules/check`, { method: 'POST', body: { within } }),
    // `etag` is the series ETag the table carries (`series.etag`).
    changeMeetingDay: (id, meetingDay, etag) => request(`${seriesPath(id)}/calendar`, {
      method: 'PUT',
      body: { meeting_day: meetingDay },
      etag,
    }),
  };
  const post = (path, body, etag) => request(path, { method: 'POST', body, etag });
  return {
    ...program,
    seriesList: ({ signal } = {}) => request(base, { signal }),
    series: (id) => request(seriesPath(id)),
    saveSeries: (id, series, etag) => request(seriesPath(id), { method: 'PUT', body: { series }, etag }),
    resolveArtwork: (id, itemUids) => post(`${seriesPath(id)}/artwork/resolve`, { itemUids }),
    defaultsArtwork: (id) => request(`${seriesPath(id)}/defaults/artwork`),
    planningContext: (id, { signal } = {}) => request(`${seriesPath(id)}/planning-context`, { signal }),
    plans: (id, { signal } = {}) => request(`${seriesPath(id)}/plans`, { signal }),
    plan: (id, planId, { signal } = {}) => request(planPath(id, planId), { signal }),
    createPlan: (id, input) => post(`${seriesPath(id)}/plans`, input),
    savePlan: (id, planId, plan, etag) => request(planPath(id, planId), { method: 'PUT', body: { plan }, etag }),
    transition: (id, planId, action, etag) => post(`${planPath(id, planId)}/${encode(action)}`, {}, etag),
    people: ({ signal } = {}) => request(`${peoplePath}?includeArchived=true`, { signal }),
    createGuest: (guest, etag) => post(`${peoplePath}/guests`, guest, etag),
    updateGuest: (id, guest, etag) => {
      return request(`${peoplePath}/guests/${encode(id)}`, { method: 'PUT', body: guest, etag });
    },
    archiveGuest: (id, etag) => post(`${peoplePath}/guests/${encode(id)}/archive`, {}, etag),
    describe: (target, action) => post('/api/v1/participant-launches/describe', { target, action }),
  };
}
export const agendaClient = createAgendaClient();
