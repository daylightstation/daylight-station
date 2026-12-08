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
 * createGuest(name) resolves to the new guest's directory entry. After any
 * failure it reads the directory again and takes the guest if the create
 * landed; when the directory had only moved on, it retries once with the
 * same guest id.
 */
export function usePeopleDirectory(client) {
  const [people, setPeople] = useState([]);
  const etag = useRef(null);

  const load = useCallback(async () => {
    const { document, etag: next } = await client.people();
    etag.current = next;
    const entries = document.people || [];
    setPeople(entries);
    return entries;
  }, [client]);

  useEffect(() => {
    if (typeof client.people !== 'function') {
      return;
    }
    load().catch(() => {});
  }, [client, load]);

  /** After a failed create: the directory read again, and the guest if it was made after all. */
  const madeAfterAll = useCallback(async (guestId) => {
    try {
      const entries = await load();
      return entries.find((entry) => entry.person?.kind === 'guest' && entry.person.id === guestId) || null;
    } catch {
      return null;
    }
  }, [load]);

  const createGuest = useCallback(async (name) => {
    // One id for every attempt, so a create that landed is found, never made twice.
    const guest = { id: newGuestId(), name };
    const send = async () => {
      if (!etag.current) {
        await load();
      }
      return client.createGuest(guest, etag.current);
    };
    let result;
    try {
      result = await send();
    } catch (error) {
      const found = await madeAfterAll(guest.id);
      if (found) {
        return found;
      }
      if (!isStale(error)) {
        throw error;
      }
      try {
        result = await send();
      } catch (retryError) {
        const foundLater = await madeAfterAll(guest.id);
        if (foundLater) {
          return foundLater;
        }
        throw retryError;
      }
    }
    etag.current = result.etag || etag.current;
    setPeople((previous) => [...previous, result.document]);
    return result.document;
  }, [client, load, madeAfterAll]);

  return { people, createGuest };
}
