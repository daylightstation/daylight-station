import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Alert, Stack, Text, Title } from '@mantine/core';
import { useRefreshableRead } from '../../../../../frontend/src/lib/hooks/useRefreshableRead.js';
import { agendaClient } from './agendaClient.js';
// A series planned in the table (one program, a column per meeting date).
function isTableSeries(document) {
  return document.schema === 'agenda-series/v2';
}

/** With exactly one active series, and that one planned in the table, it opens directly. */
function onlyTableSeries(rows) {
  const active = (rows || []).filter(({ document }) => document.status !== 'archived');
  if (active.length !== 1 || !isTableSeries(active[0].document)) {
    return null;
  }
  return active[0].document;
}

/** A weekly series' plans for this week and next, by state. */
async function weeklyStatus(client, document, signal, childReads) {
  const plansRead = client.plans(document.series_id, { signal });
  childReads.push(plansRead);
  const contextRead = client.planningContext(document.series_id, { signal });
  childReads.push(contextRead);
  const [plans, context] = await Promise.all([plansRead, contextRead]);
  const status = (week) => {
    const plan = plans.document.plans.find((entry) => entry.document.week_of === week);
    return plan?.document.state || 'missing';
  };
  return { document, thisStatus: status(context.document.thisWeek), nextStatus: status(context.document.nextWeek) };
}

function seriesPath(document) {
  return `/admin/content/agendas/${encodeURIComponent(document.series_id)}`;
}

function isArchived({ document }) {
  return document.status === 'archived';
}

function SeriesEntry({ document, thisStatus, nextStatus }) {
  return (
    <div>
      <Link to={seriesPath(document)}>{document.title}</Link>
      {thisStatus && (
        <>
          <Text>This week: {thisStatus}</Text>
          <Text>Next week: {nextStatus}</Text>
        </>
      )}
    </div>
  );
}

function ArchivedSeries({ rows }) {
  const archived = rows.filter(isArchived);
  if (!archived.length) {
    return null;
  }
  return (
    <details>
      <summary>Archived agendas</summary>
      {archived.map(({ document }) => (
        <div key={document.series_id}>
          <Link to={seriesPath(document)}>{document.title}</Link>
        </div>
      ))}
    </details>
  );
}

export default function AgendasIndex({ client = agendaClient }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const read = useCallback(async (isCurrent, signal) => {
    const childReads = [];
    try {
      const { document: { series } } = await client.seriesList({ signal });
      if (!isCurrent()) {
        return;
      }
      const nextRows = await Promise.all(series.map(async ({ document }) => {
        if (document.status === 'archived' || isTableSeries(document)) {
          return { document };
        }
        return weeklyStatus(client, document, signal, childReads);
      }));
      if (isCurrent()) {
        setRows(nextRows);
      }
    } catch (failure) {
      if (isCurrent()) {
        setError(failure.message);
      }
      // Keep the scope cancelable while siblings of a failed read are still pending.
      await Promise.allSettled(childReads);
    }
  }, [client]);
  const { reload } = useRefreshableRead(read);
  useEffect(() => {
    reload();
  }, [reload]);
  const only = onlyTableSeries(rows);
  if (only) {
    return <Navigate replace to={seriesPath(only)} />;
  }
  return (
    <Stack>
      <Title order={2}>Agendas</Title>
      {error && <Alert color="red">{error}</Alert>}
      {!rows && !error && <Text>Loading agendas…</Text>}
      {rows?.filter((row) => !isArchived(row)).map((row) => <SeriesEntry key={row.document.series_id} {...row} />)}
      {rows && <ArchivedSeries rows={rows} />}
    </Stack>
  );
}
