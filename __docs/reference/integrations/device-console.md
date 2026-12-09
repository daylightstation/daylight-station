# Device Console

The Admin app provides a server-proxied control surface for every registered
device whose `content_control.provider` is `daylight-android` (the
DaylightStation Android app):

```text
/admin/household/devices/{deviceId}/console
```

Open a device from **Admin → Household → Devices**, then select **Kiosk
Console**. The link is absent for devices using other content providers.

## Capabilities

The console reads the device's status, displays a current PNG screenshot,
lists the app's settings, and groups operations for:

- screen power, brightness, foregrounding, and page navigation;
- kiosk locking and maintenance mode;
- releasing and resuming device-owner policy;
- app restart and device reboot;
- music-stream volume, text-to-speech, and overlay messages;
- launching a validated Android package.

`GET /status` carries `provider` and `capabilities.actions`, the actions that
device has; the console shows only those controls.

## Brightness and music volume fields

Both are intents under the settle rule (`shared/contracts/intent/settle.mjs`, hook
`useSettledNumber`). A status read never overwrites an unsaved edit. After Apply the field
holds the applied value until a read that started after the command was accepted is within
2 of it; after 15 s, or a fresh differing read 4 s or more after accept, the field shows the
actual with "<device>'s brightness didn't change" for 4 s. Music volume seeds from
`summary.volume` when a provider reports one (the current adapter does not); otherwise the
field is empty and says "unknown", and Set does nothing until a number is typed.

Both fields send through the device's one newest-wins serializer
(`shared/contracts/intent/serialize.mjs`), each field its own waiting slot: one command in flight
for the tablet; an Apply made meanwhile replaces only that field's Apply still waiting (the other
field's waits its turn, in tap order), and one that waited over 5 s for its turn is dropped with "<device>'s brightness didn't change: Too slow to
send; try again". A refused command's words carry its reason the same way.

## Admin API

All endpoints are beneath:

```text
/api/v1/admin/household/devices/{deviceId}/console
```

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/status` | Normalized summary plus full non-secret device information |
| `GET` | `/screenshot` | Uncached `image/png` with `X-Captured-At` |
| `GET` | `/settings` | Typed settings with `editable` and `sensitive` metadata |
| `POST` | `/actions/{action}` | Validated semantic operation |
| `PUT` | `/settings/{key}` | Apply one setting using `{ "value": ... }` |

The browser submits only a registered device ID and semantic operation. The
backend resolves the device address, control port and `auth_ref` from current
household configuration for every request, and sends the call to
`DaylightAndroidRemoteAdministrationAdapter`.

## Behavior

- **Actions.** `maintenance-enable` unlocks the kiosk for a fixed window,
  after which the app relocks itself; `maintenance-disable` locks it.
- **Status.** Fields the app does not report (storage, orientation) are empty.
- **Settings.** The list shows the app's own setting keys, which are dotted
  (for example `webview.startUrl`). The app declares a type for each one
  (`STRING`, `BOOLEAN` or `INTEGER`) and rejects unknown keys and wrong types
  itself, so a listed setting is editable; the backend checks only that the
  key is listed and the value has the declared type. An integer is edited as
  a number with no range limit. A few are listed and never editable from the
  console, because changing them widens what the device will do or who may
  drive it: every `debug.*`, `control.*` and `lockdown.*` setting
  (`lockdown.required` among them, which the device itself never accepts), and
  `webview.bridgeOrigins` and `webview.startUrl`. A write to one is refused
  before it reaches the device. Credential-like keys stay masked and read-only.
- **Owner policy.** `owner-release` (`POST /device-owner/release`) undoes the
  owner policy of every capability that applies it (lock task, the persistent
  HOME, restrictions) and holds it released; `owner-resume`
  (`POST /device-owner/resume`) clears the hold and applies it again. Neither
  takes parameters, and neither gives up device ownership, which is done over
  USB only. A device that is not owner answers 409 (`not_device_owner`); one
  where a step failed answers 500 with what failed.
- **Restart and reboot.** The app answers and then goes away, and the
  connection can drop first. For `restart-app` and `reboot`, a drop or timeout
  after the request went out is reported as sent; a connection that was never
  made is still an error. When the device cannot reboot itself, the message
  carries the device's reason (for example "device owner required").
- **When the kiosk cannot act.** A device that is in the wrong state for a
  command answers 409, and the console shows why in plain words
  (`DAYLIGHT_ANDROID_CONFLICT`: "the kiosk window is not open", "the kiosk is
  not in front", "an update is already running"). A device that answered and
  then failed on a page or download gives `DAYLIGHT_ANDROID_DEPENDENCY_FAILED`
  (502) or `DAYLIGHT_ANDROID_DEVICE_TIMEOUT` (504), which are different from
  the device itself not answering.
- **Home alias.** Turning the app's HOME alias on or off
  (`POST /lockdown/home`) is not offered here. It changes which app the
  device's home button opens, and is done from the device's command line tool.
- **Errors.** Gateway failures carry `DAYLIGHT_ANDROID_*` codes
  (`_TIMEOUT` 504, `_UNREACHABLE` / `_AUTH_REJECTED` / `_COMMAND_REJECTED` /
  `_INVALID_RESPONSE` 502, `_CONFIGURATION_ERROR` 503, `_UNSUPPORTED` 501).

## Safety boundaries

- The per-device token stays server-side, is sent only as a request header,
  and is never logged.
- URL loads accept only absolute HTTP(S) URLs. App launches accept Android
  package names, not intents. Unknown action parameters, including a client
  supplied host, intent, or debug option, are rejected.
- Screenshots are never cached. Failed refreshes invalidate the displayed image
  so an old screen is not presented as current.
- JavaScript injection, raw commands, shell access, log retrieval, file/APK
  management, and credential editing are outside this surface.
- Live automated verification is read-only. Commands that affect a physical
  device require an operator to use the console.

Device configuration is described in
[ADB integration](./adb.md#the-daylight-android-provider). The in-page
JavaScript bridge (`window.daylight`, wrapped by `frontend/src/lib/kioskBridge.js`)
is separate; the console uses the app's LAN control API and does not depend on
the bridge being present in the loaded page.
