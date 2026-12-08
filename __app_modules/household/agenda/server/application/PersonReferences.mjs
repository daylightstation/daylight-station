/**
 * Where Agenda still names a person: a program's people (v2), a weekly
 * template's participants (v1), or a list that is still open (v2 `open`,
 * v1 `draft` or `published`). Held lists are history and keep their own
 * display snapshot, so they do not count.
 */
function namesPerson(entries, person) {
  if (!Array.isArray(entries)) {
    return false;
  }
  return entries.some((entry) => entry?.person?.kind === person.kind && entry.person.id === person.id);
}

function isOpenList(document) {
  if (document?.schema === 'agenda-plan/v2') {
    return document.status === 'open';
  }
  return ['draft', 'published'].includes(document?.state);
}

export class PersonReferences {
  constructor({ store }) {
    if (!store) {
      throw new Error('Program store required');
    }
    this.store = store;
  }

  /** Every reference, as { seriesId, where: 'program' | 'template' | 'list', planId? }. */
  async find({ householdId, person }) {
    const references = [];
    for (const seriesId of await this.store.listSeriesIds({ householdId })) {
      const ids = { householdId, seriesId };
      const series = (await this.store.readSeries(ids))?.document;
      if (!series) {
        continue;
      }
      if (series.schema === 'agenda-series/v2') {
        const program = (await this.store.readProgram(ids))?.document;
        if (namesPerson(program?.people, person)) {
          references.push({ seriesId, where: 'program' });
        }
      } else if (namesPerson(series.defaults?.participants, person)) {
        references.push({ seriesId, where: 'template' });
      }
      for (const { planId, document } of await this.store.listPlanFiles(ids)) {
        if (isOpenList(document) && namesPerson(document?.participants, person)) {
          references.push({ seriesId, where: 'list', planId });
        }
      }
    }
    return references;
  }
}
