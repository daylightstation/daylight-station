# Parent presence on the shared piano kiosk

A child's piano gate is their schoolwork (`piano.games`, gate `school.day-complete`). A
parent's is presence: their profile on the shared piano kiosk opens only while State Gates
grants `piano.adult-profile` for that parent on that kiosk.

## The gate

| Piece | Id | Meaning |
|---|---|---|
| Publishers | `parent-code`, `parent-phone` | Made inside State Gates composition; only `ParentPresenceByCode` holds their principals |
| Claim types | `parent-code.verified`, `parent-phone.verified` | Boolean, subject `learner` (the parent), period `interval` |
| Period | `parent-present:<deviceId>` | One per kiosk, `startsAt: 0, endsAt: null`; the assertion's `validUntil` ends it |
| Gate | `parent.present` | `any` of the presence methods: the code claim or the phone claim |
| Entitlement | `piano.adult-profile` | `fail_closed` |

Both methods open the same grant: five minutes, renewed while in use, never past an hour,
locked by the kiosk (lock publishes `false` on both claims).

## The parent code

The six-digit code from the parent's authenticator, the same TOTP the household tablet's
padlock takes (RFC 6238, SHA-1, 30 s, 6 digits, one step of drift either side). The secret is
the daylight-android household auth's `placeholders.tablet_totp_secret`; the server reads it on
each check and never returns or logs it, nor the code. A used step never counts again. Three
wrong codes in a row are free, then every code (every kiosk, every parent) is refused for 30 s,
1, 2, 4 minutes, at most an hour. Attempts run one at a time. A restart forgets the lockout run
and the open grants.

A parent is a household member whose profile has `type: owner` or a `parent`/`guardian` role.

| Call | Answers |
|---|---|
| `GET /api/v1/state-gates/parent-code` | `{parents, configured, idleMs, lockedOutUntil}` |
| `POST /api/v1/state-gates/parent-code {subjectId, deviceId, code}` | `{ok: true, validUntil}`, `{ok: false, reason: wrong\|locked, lockedOutUntil?}`; 403 `NOT_A_PARENT`; 503 `PARENT_CODE_UNAVAILABLE` (no secret, unreadable) |
| `POST .../parent-code/renew {subjectId, deviceId}` | Extends an open grant to 5 minutes from now, never past an hour from the code; `{ok: false, reason: expired}` otherwise |
| `POST .../parent-code/lock {subjectId, deviceId, reason?}` | Publishes `false` |

Logs: `state-gates.parent-code.{opened, wrong, refused-locked, not-configured, locked, ...}`.

## The phone

A biometric approval on a phone the parent enrolled. The kiosk asks; approvals raises a
request of type `parent.presence` that only that parent is asked and can decide
(`approvers: subject`), signed with the device-trust biometric key (`tier: high`: an
Android Key Attestation key that needs a Class 3 biometric for each use). Approvals hands the
verified decision to State Gates (`grant: handoff`, wired by entitlement
`piano.adult-profile`), which opens a grant only when:

- State Gates raised that request, for that parent and that kiosk, and it is still pending and
  in time (the approval's `expires_after`); each request works once;
- the decider is that parent, with the biometric key, on a phone they own with an active key;
- that phone and key are enrolled for the parent.

Enrolling: "Set up my phone" on the pad, then the parent code. The right code opens the profile
and asks the phone to enrol; State Gates allows an enrol request only within two minutes of a
right code for that parent on that kiosk. Enrolments are ids only (device and key), in
`household/state/state-gates/parent-phones.yml`. The pad offers "Approve on my phone" only
for a parent with an enrolled phone; the code always stays.

| Call | Answers |
|---|---|
| `POST /api/v1/state-gates/parent-code/phone {subjectId, deviceId, enrol?}` | `{ok: true, requestId, expiresAt}`, `{ok: false, reason: not-enrolled\|already-open\|limit}`; 403 `CODE_FIRST` (enrol without a fresh code); 503 `PARENT_PHONE_UNAVAILABLE` |
| `GET .../parent-code/phone/:requestId?subjectId&deviceId` | `{state: pending\|open\|refused\|expired, validUntil?}`; 404 to anyone but the kiosk and parent that asked |

`GET /parent-code` adds `phones: {<parentId>: ready|setup|none}`. Logs:
`state-gates.parent-code.{phone-asked, phone-enrolled, phone-refused, ...}`, `approvals.handoff`.

## The kiosk

`PianoUserContext` holds the grant in memory only. Every route to a parent profile (picker,
chip, home cards, launch commands, `?user=`, a restored selection) passes one rule: a parent is
current only with a live grant got on this kiosk just now. A parent is never written to the
kiosk's saved player, so a reload asks again. Five minutes with no touch, key or note locks it
(use renews it about once a minute), and so does the server's window running out. Then the
kiosk goes back to whoever played before, or Guest. Cancel on the pad stays with them.

The open kiosk is any browser with a `?device=` identity (every kiosk launch URL), or one with
no sign-in for that person. A parent's own signed-in browser with no kiosk identity is not
asked for their own profile. Until the parent list arrives, or when it cannot be read, every
profile School does not gate (`schoolLearner: false`) needs the code.

## Turning it on

The installed policy carries these definitions. A household `state-gates/config.yml` replaces
the installed graph, so it must add them too: the `parent-code` publisher, the
`parent-code.verified` claim type, the `parent.present` gate and the `piano.adult-profile`
entitlement as in `installedStateGatesPolicy.mjs`, with `policy_revision` raised by one. Until
then a right code cannot be recorded (`state-gates.parent-code.publish-failed`, a 503), the kiosk
says it cannot check the code, and no parent profile opens on the piano kiosk.

The phone also needs, in `household/state-gates/approvals.yml`, a request type
`parent.presence`: `entitlement: piano.adult-profile`, `grant: handoff`, `approvers: subject`,
`tier: high`, `subjects` the parents, `requesters` the piano kiosk's device id (the `?device=`
of its launch URL, a device in devices.yml), `expires_after: PT2M`, `deny_message: off`,
`conditions: {default_terms: {minutes: 5}}`. Each parent's phone must be in devices.yml with
`owner:` that parent and an active device-trust biometric key. Until then the pad offers no
phone.
