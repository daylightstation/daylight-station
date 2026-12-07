# TV app main menu: clean-up and "show when" rules (design)

Status: owner answered the three open questions (2026-12-06); Christmas list still to review. Nothing is built.

## Intent
The living-room TV app menu (`menus/tvapp.yml`) has junk and one-offs, and some
entries only make sense on certain days or seasons. The owner wants a short main
menu: Games on Saturdays, Sunday things on Sundays, Christmas things between
Thanksgiving and Epiphany, with no yearly maintenance.

## Goals
- Remove Cooking, Science, King of Dreams. Keep Zoom and the other app launchers.
- Games: Saturdays only.
- Sunday: its own submenu, Sundays only: Scriptures, Ambiance (nested list of
  its configurations), Holy Moly.
- FHE: stays on the root menu, shown Sundays and Mondays only (owner ruling).
- Christmas & Holidays: new submenu shown Thanksgiving..Epiphany every year
  (computed), holding Christmas art, playlists, movies, collections.
- Christmas art lives there now; Gallery/Art reorganisation is deferred.

- Pinned (owner, added after approval): Tabernacle Songs and Christmas Ambient (Gentle Christmas
  music + Christmas art) are first on the root menu as the default mainstays; Christmas
  Ambient shows in season.

## Non-goals / anti-goals
- No yearly hand-edited dates; no per-day or per-season copy of the menu.
- Hiding must not strand a legitimate use: FHE is held Sunday/Monday, so it shows both days.

## Findings
- `days` on a list item is only honoured for `programs` lists (ListAdapter ~line 1089);
  on a menu like TVApp it does nothing. Saturday/Sunday visibility needs a new rule.
- A season window already exists for art: `__app_modules/media/art/server/adapters/seasonal.mjs`
  (`anchorDay`, `localDay`; `from: thanksgiving+1`, `to: epiphany`, rolls into next year).
  The menu rule reuses these rather than inventing a second implementation.
- Plex already holds what the Christmas submenu needs (ids below, read via the Plex CLI).

## Approaches
1. **Server-side `show_when` on menu items (chosen).** `show_when: {days:[Saturday]}`
   and/or `{season: christmas}`; the server drops hidden items when building the menu.
   Seasons are named once in config using the art module's anchor grammar.
   One behaviour for every screen; previewable by date.
2. Same rule in the TV front end: duplicated per screen type, can disagree with the
   server clock. Rejected.
3. Swap `tvapp.yml` nightly: fragile, fights the admin editor. Rejected.

## Design
- Rule: optional `show_when` on a menu item: `days` (existing names/presets) and `season`
  (a name in a seasons config); both given = both must hold; absent = always shown.
  Evaluated per request in the household timezone.
- Seasons config (household file): `christmas: {from: thanksgiving+1, to: epiphany}`.
  The art module starts the day after Thanksgiving; the owner said "between Thanksgiving
  and Epiphany" (owner confirmed: the day after).
- Date maths extracted from `seasonal.mjs` into a shared module used by art and menus.
- Admin list editor can show/set `show_when` (add to the `ListManagementService` allow-lists
  like `days`).
- Applies to the menu build path screens use; programs' playback behaviour is unchanged.

## Menu after the change
Main: the birthday and family-video items, Cartoons, Games (Sat),
Controllers, Webcam, Morning Program, FHE (Sun+Mon), Primary, Living Scriptures, Music,
Tabernacle Songs, Gallery, Art, Nature, Chosen, Korean TV, Sunday (Sun),
Christmas & Holidays (season), app launchers. Removed: Cooking, Science, King of Dreams,
the old Sunday School entry (its contents move into Sunday; stale items reviewed with the owner).

Sunday (Sundays only): Scriptures, Ambiance (nested), Holy Moly, Come Follow Me 2026.

Christmas & Holidays (proposal, owner to adjust):
- Art: Christmas art (`art:seasonal`; Sacred / Secular / Winter as choices).
- Ambiance: `query:christmas-ambiance` (already rotates by weekday).
- Music playlists: Classic 672291, Choral 672290, Gentle 461309, Pop 672292, Kids 619382,
  Christmas Stories 374381.
- Tabernacle: Tabernacle Songs, Tabernacle Stories, Tabernacle Christmas collections 615293, 519323.
- Movies & shows: Christmas 81061, Kids Christmas 672868, Christmas on Stage 672867,
  video playlists 672901 and 452833, Freeform 25 Days 776553.
- Christmas Eve (list:ChristmasEve), shown Dec 24 only.
The old Season Content section folds into this submenu; Fireworks and School stay off.

## Constraints
- Prod data is root-owned/ACL'd: edit through the container or admin API, never `sed`.
  Work in a worktree, deploy through the gate, reload the TV after.
- Verify each Plex id still resolves before shipping.

## Left to the builder
File names/locations, `show_when` schema and validation, admin-editor UI, tests (day and
season boundaries, year rollover, varying Thanksgiving dates), migration of `tvapp.yml` and
`sundayschool.yml` via the admin path, a render/log check on the TV.

## Open for the owner
Review the Christmas & Holidays submenu list (owner could not open this file; list pasted in chat).
