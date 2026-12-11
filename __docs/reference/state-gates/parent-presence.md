# Parent presence on the shared piano kiosk

A child's piano gate is their schoolwork (`piano.games`, gate `school.day-complete`). A
parent's is presence: their profile on the shared piano kiosk opens only while State Gates
grants `piano.adult-profile` for that parent on that kiosk.

## The gate

| Piece | Id | Meaning |
|---|---|---|
| Publisher | `parent-code` | Made inside State Gates composition; only `ParentPresenceByCode` holds its principal |
| Claim type | `parent-code.verified` | Boolean, subject `learner` (the parent), period `interval` |
| Period | `parent-present:<deviceId>` | One per kiosk, `startsAt: 0, endsAt: null`; the assertion's `validUntil` ends it |
| Gate | `parent.present` | `any` of the presence methods; today one child, the parent-code claim |
| Entitlement | `piano.adult-profile` | `fail_closed` |

`any` is deliberate: a second method (a biometric approval on the parent's phone) is one more
child on the same subject and period, with no change for the kiosk.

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
