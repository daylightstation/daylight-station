// usePeopleDirectory.js — the household's people directory for the planner:
// users and named guests (archived guests too, so a stored person keeps a
// name), and a way to add a named guest.
import { useCallback, useEffect, useRef, useState } from 'react';

function newGuestId() {
  return `guest_${crypto.randomUUID()}`;
}

/** A refusal that means the directory moved on since it was read. */
function isStale(error) {
  return error?.code === 'revision_conflict' || error?.status === 428;
}

/**
 * { people, createGuest(name) }
 * people: [{person: {kind, id}, display: {name, avatar}, active}]
 * createGuest(name) resolves to the new guest's directory entry. When the
 * directory has moved on since it was read, it reads it again and retries once.
 */
export function usePeopleDirectory(client) {
  const [people, setPeople] = useState([]);
  const etag = useRef(null);

  const load = useCallback(async () => {
    const { document, etag: next } = await client.people();
    etag.current = next;
    setPeople(document.people || []);
  }, [client]);

  useEffect(() => {
    if (typeof client.people !== 'function') {
      return;
    }
    load().catch(() => {});
  }, [client, load]);

  const createGuest = useCallback(async (name) => {
    const guest = { id: newGuestId(), name };
    const send = () => client.createGuest(guest, etag.current);
    let result;
    try {
      if (!etag.current) {
        await load();
      }
      result = await send();
    } catch (error) {
      if (!isStale(error)) {
        throw error;
      }
      await load();
      result = await send();
    }
    etag.current = result.etag || etag.current;
    setPeople((previous) => [...previous, result.document]);
    return result.document;
  }, [client, load]);

  return { people, createGuest };
}
