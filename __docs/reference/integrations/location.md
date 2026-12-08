# Location

The household's location service. Phones send their positions to Daylight; Daylight
keeps them in a self-hosted location store (GeoPulse today) and answers everything
else (the Life day view, the lifelog, the gap watch) from there. The phone never
talks to the store and never holds its credentials.

Code: `__capabilities/location/server`. Other owners import only its `public.mjs`.

## Layout

| Layer | Holds |
|---|---|
| `domain/` | `Point`, `Place`, `Stay`, `GeofenceTransition`, `Presence`, `IngestBatch`; the `SourceGap` rule; `geo` (distance, bounding box). Pure: no clock, no I/O, no vendor names |
| `application/ports/` | `ILocationStore` (ingest), `ILocationTimelineSource` (reads), `IIngestLedger`, `ILocationEvents`, `IDeviceAuthorizer`, `IPresenceWitness`, `ISourceHealthSink`, `IClock` |
| `application/usecases/` | `IngestPoints`, `AuthorizeLocationDevice`, `LocationSourceWatch` |
| `adapters/` | `geopulse/GeoPulseLocationStore.mjs` (the only file with GeoPulse URLs and JSON), `YamlIngestLedger`, `EventBusLocationEvents`, `DeviceTokenAuthorizer`, `HomeAssistantPresenceWitness`, `HarvesterHealthSourceSink`, `MemoryLocationStore` (tests), `SystemClock` |
| `api/locationRouter.mjs` | `/api/v1/location/*`; receives wired use cases |
| `composition.mjs` | `createLocationModule(deps)`: the only place adapters are built and wired |
| `public.mjs` | The only entry for other owners |

`vendorNeutral.test.mjs` fails if `geopulse` or `owntracks` appears in `domain/`,
`application/` or `api/`.

## HTTP API

All under `/api/v1/location`. JSON. Every answer carries
`Cache-Control: private, no-store`. Errors are
`{ok: false, error, message, retryAfterSeconds?}`; a 503 also sets `Retry-After`.
The routes are mapped in `app_routes` as `location: [location/*]` (household roles
admin, parent, member and kiosk), and the router checks each caller itself.

### Phone credentials

A phone request carries three things, checked before the body is used:

1. `X-Daylight-Device: fleet:<device key>`.
2. `Authorization: Bearer <device token>`: the phone's inbox token, checked the same
   way as the phone inbox (household auth `daylight-android`, or the device's
   `content_control.auth_ref`). A rotated token needs no restart.
3. `?user=<username>`, which must be listed in the device's entry in `devices.yml`:

   ```yaml
   phone:
     location:
       users: [<username>]
   ```

| Request | Answer |
|---|---|
| No device header and no token | 401 `device_token_invalid` |
| A device with no `location.users` (an emulator, a kiosk), or a token with no device header | 403 `device_not_allowed` |
| A bound device with a missing or wrong token | 401 `device_token_invalid` |
| A user the device is not bound to | 403 `device_not_allowed` |

`fleet:phone-emulator` has no binding, so an emulator build can never write production.

### `POST /points?user=<u>` (phone)

```json
{
  "batchId": "b-01JF...",
  "deviceId": "daylight-phone",
  "client": { "app": "0.1-phone.310", "profile": "balanced", "activity": "in_vehicle",
              "permissions": { "fine": true, "background": true }, "onHomeWifi": false,
              "queueDepth": 37, "share": null },
  "points": [ { "id": "p-<install>-<seq>", "at": "2026-12-08T17:02:11.000Z",
                "lat": 47.61, "lng": -122.33, "accuracyM": 12, "altitudeM": null,
                "speedMps": 13.4, "bearing": 270, "battery": 0.64, "kind": "fix" } ],
  "events": [ { "id": "e-<install>-<seq>", "kind": "geofence", "placeId": "home",
                "transition": "enter", "at": "...", "lat": 47.6, "lng": -122.3, "accuracyM": 30 } ]
}
```

- `batchId`: 8 to 64 of `A-Z a-z 0-9 _ -`, made by the phone. `deviceId` is the
  source name the store files the points under (fixed per install kind).
- Unknown readings are `null`, never 0. `battery` is 0 to 1. `kind` is `fix` or `heartbeat`.
- At most 500 points and 50 events per batch.

| Status | Body | The phone |
|---|---|---|
| 200 | `{ok: true, batchId, stored: true, duplicate: false, store: {saved, duplicate, filtered}}` | Drops the batch |
| 200 | `{ok: true, batchId, duplicate: true}` | Drops the batch (a resend of a stored batch) |
| 400 | `invalid_batch` | Parks the batch |
| 413 | `too_large` | Splits the batch |
| 422 | `invalid_batch` with `rejected: [{id, reason}]`, `stored: true` | Parks the refused points, drops the rest (they were stored) |
| 401 / 403 | `device_token_invalid` / `device_not_allowed` | Holds the queue and retries later |
| 503 | `store_unconfigured` (retry 1 h), `store_unavailable` (retry 60 s, or 5 min after the store refused its credential), `ledger_unavailable` | Keeps the queue, retries after `retryAfterSeconds` |

How a batch is handled (`IngestPoints`):

1. A bad point or event is refused on its own (`rejected`); the rest go on.
2. The ingest ledger (`household/location/ingest-ledger.yml`, kept 7 days) says
   whether the batch id was stored already. If so: answer duplicate, do nothing.
3. Once per batch, before the store is called: new geofence events are recorded by
   id, and `location.points.received` is published on the event bus (topic
   `location`; user, batch id and counts, never coordinates). The ledger marks the
   batch `live`, so a resend never repeats these effects.
4. The points go to the store in chunks of 500. When all are stored the ledger
   marks the batch `stored`. If the store is not set up or not answering, the
   phone keeps the batch and resends it; the store skips points it already holds.

Batches for one user are handled one at a time. An unreadable or corrupt ledger
answers 503 and nothing is processed twice.

## The store adapter (GeoPulse)

`adapters/geopulse/GeoPulseLocationStore.mjs`, credentials from the per-user auth
file `data/users/<user>/auth/geopulse.yml`:

```yaml
url: http://<GeoPulse address on the container network>
token: <personal API token with scopes read, write, gps:ingest>
# singleIngest: true   # only for a GeoPulse without the batch ingest endpoint
```

A user without this file answers `unconfigured`: `POST /points` is 503
`store_unconfigured` and the gap watch skips the user.

| Use | GeoPulse call |
|---|---|
| Ingest | `POST {url}/api/v1/gps/ingest/home-assistant/batch`, `Authorization: Bearer`, at most 500 items. Each point becomes `{device_id, timestamp, location: {latitude, longitude, accuracy, altitude, speed}, battery: {level}}` (level in percent), `null` for every unknown. A 413 splits the call in two once. A 404 switches the user to `POST /api/v1/gps/ingest/home-assistant`, one item a call, 10 at a time |
| Newest point | `GET /api/v1/gps/points/path?from&to`, `X-API-Key` |

Rules for every call: 7 s timeout, no redirects, the URL must be http(s) with no
user or password in it. 401 or 403: `unavailable` with `reason: 'auth'`, logged as
`location.store.auth_failed`, and the user's store is not called again for 5
minutes. 5xx, timeouts and connection errors: `unavailable`, retry in 60 s. The
token never appears in a log line.

### Setting up and rotating the token

1. In GeoPulse: Profile, API tokens, create a token with scopes `read`, `write`
   and `gps:ingest`.
2. Save it in the user's `auth/geopulse.yml` with the `url` above. Never paste it
   on a command line or into a log.
3. To rotate: create the new token, replace it in the file, then revoke the old
   one in GeoPulse. The file is read on every call, so no restart is needed.

## Gap watch

`LocationSourceWatch` notices a phone that stopped reporting and pushes through the
harvester health monitor: see
[Harvester health and reconnect](../harvesters/health-and-reconnect.md#phone-location-watch).

## Log events

- `location.ingest.stored` (info), `location.ingest.store_failed`,
  `location.ingest.publish_failed` (warn), `location.ingest.ledger_unreadable`,
  `location.ingest.ledger_unwritable` (error)
- `location.device.refused` (warn): status, reason, device key and user; never a token
- `location.store.auth_failed`, `location.store.rejected` (warn),
  `location.store.unavailable`, `location.store.single_ingest` (info)
