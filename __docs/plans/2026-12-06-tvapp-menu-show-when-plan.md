# TV menu `show_when` + clean-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menu items can declare `show_when` (weekdays and/or a named season) and the TV app menu is reorganised using it.

**Architecture:** Season/date maths moves out of the art module into one shared pure module. A pure `isShownNow(item, ctx)` decides visibility; `ListAdapter` applies it where it already skips `active: false`. The menu data change is made last, through the container, after deploy.

**Tech Stack:** Node ESM (`.mjs`), vitest (`tests/_infrastructure/config/vitest.config.mjs`), YAML list files in the data volume.

**Spec:** `__docs/plans/2026-12-06-tvapp-menu-cleanup-design.md`

## Global Constraints
- Work in a worktree off origin/main; never build or merge in the main checkout. Deploy only via the deploy gate (`/opt/Code/DaylightStation-ops/scripts/deploy-gate.sh`, exit 0), then `./tools/scripts/build-daylight.sh` and the stop/rm/`sudo deploy-daylight` sequence from CLAUDE.local.md.
- Season "christmas" = `from: thanksgiving+1`, `to: epiphany` (inclusive; rolls into next year). Owner confirmed "the day after Thanksgiving".
- Weekday names reuse `normalizeListDays` (`Sunday, M, T, W, Th, F, Saturday`, presets, `M•W•F`).
- FHE: root menu, `days: [Sunday, M]`. Games: `days: [Saturday]`. Sunday submenu: `days: [Sunday]`. Christmas & Holidays: `season: christmas`.
- Prod data is written only through `sudo docker exec daylight-station sh -c` (full-file rewrite, never `sed -i`); never `rm` in the data tree; back up each file first.
- Only adapters know providers; no household names or hardware ids in code, tests or commit messages.
- Pinned (owner, 2026-12-06): Tabernacle Songs and Christmas Ambient (Gentle Christmas music + Christmas art) are the first two items of the root menu, the default mainstays. Tabernacle Songs always; Christmas Ambient `season: christmas`.
- Do not touch `menus/sundayschool.yml` (leave the file; just stop linking it).

## Review Focus
- Unknown season name or malformed `show_when`: item stays visible and a warning is logged (never hide silently).
- Season edges: Thanksgiving+1 itself shown, Thanksgiving day not; Jan 6 shown, Jan 7 hidden; Jan 1 (year rollover) shown; a Thanksgiving falling on Nov 22 and on Nov 28.
- Timezone: 11:30 pm Pacific on the last day is still "today" though it is the next day in UTC.
- `show_when` survives an admin save/load round trip of a list (it is not stripped).
- A hidden item is hidden in both the menu listing and the playable-resolution path (no queueing a hidden item).

---

### Task 1: Shared season calendar module

**Files:**
- Create: `shared/calendar/seasonCalendar.mjs`, `tests/unit/calendar/seasonCalendar.test.mjs`
- Modify: `__app_modules/media/art/server/adapters/seasonal.mjs` (import instead of define)

**Interfaces:**
- Produces: `anchorDay(spec: string, year: number): number`, `localDay(now: Date, timeZone: string): {year:number, num:number, weekday:'sun'|...|'sat'}`, `activeSeason(seasons: {from:string,to:string}[], today): {season, start:number, startYear:number} | null`, `NAMED_SEASONS = { christmas: {from:'thanksgiving+1', to:'epiphany'} }` (a code constant; moving it to household config is a later change).

- [ ] **Step 1:** Write `seasonCalendar.test.mjs` asserting `anchorDay('thanksgiving',2026)` is the day number of Nov 26 2026 and `+1` is Nov 27; Thanksgiving 2027 is Nov 25; `activeSeason([NAMED_SEASONS.christmas], localDay(new Date('2026-11-26T20:00:00-08:00'),'America/Los_Angeles'))` is null, Nov 27 non-null, Jan 6 2027 non-null, Jan 7 2027 null, Jan 1 2027 non-null; `localDay(new Date('2026-12-07T07:30:00Z'),'America/Los_Angeles').weekday === 'sun'`.
- [ ] **Step 2:** Run `npx vitest run --config tests/_infrastructure/config/vitest.config.mjs tests/unit/calendar/seasonCalendar.test.mjs`; expect FAIL (module missing).
- [ ] **Step 3:** Move `dayNum`, `thanksgiving`, `anchorDay`, `localDay`, `activeSeason` from `seasonal.mjs` into `shared/calendar/seasonCalendar.mjs` (exact behaviour preserved), add `NAMED_SEASONS`, and make `seasonal.mjs` import them (re-export `anchorDay`, `localDay`, `WEEKDAYS` so existing importers keep working; import via `#shared/calendar/seasonCalendar.mjs`).
- [ ] **Step 4:** Run the new test and `tests/unit/art/seasonal.test.mjs`; expect both PASS.
- [ ] **Step 5:** Commit `refactor(calendar): season date maths shared by art and menus`.

### Task 2: Visibility rule

**Files:**
- Create: `__capabilities/content-catalog/server/domain/services/ListVisibility.mjs`, `ListVisibility.test.mjs` (same dir)

**Interfaces:**
- Consumes: Task 1 (`localDay`, `activeSeason`, `NAMED_SEASONS`), `normalizeListDays` from `ListPlaybackPolicy.mjs`.
- Produces: `isShownNow(item: {show_when?: {days?: string|string[], season?: string}}, ctx: {now: Date, timeZone: string, warn?: (event:string, data:object)=>void}): boolean`.

- [ ] **Step 1:** Write tests (names and assertions): no `show_when` → true; `days:['Saturday']` true on a Saturday Pacific, false on Sunday; `days:['Sunday','M']` true Sunday and Monday, false Tuesday; `season:'christmas'` per the Review Focus edge dates; days+season requires both; `season:'nope'` → true and `warn` called with `'list.show_when.unknown_season'`; `days` malformed (number) → true + warn; Saturday 11:30 pm Pacific evaluated as Saturday.
- [ ] **Step 2:** Run it; expect FAIL.
- [ ] **Step 3:** Implement `isShownNow` (weekday via `localDay(...).weekday`, compared case-insensitively against `normalizeListDays` mapped through the same Sunday/M/T/W/Th/F/Saturday → sun..sat table; season via `activeSeason([NAMED_SEASONS[name]], today)`).
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat(lists): show_when visibility rule (weekdays, named season)`.

### Task 3: Apply it in ListAdapter

**Files:**
- Modify: `__capabilities/content-catalog/server/adapters/providers/list/ListAdapter.mjs` (the two `if (item.active === false) continue;` sites, ~lines 769 and 1086; constructor for `config.now`)
- Test: `__capabilities/content-catalog/server/adapters/providers/list/ListAdapter.showWhen.test.mjs` (pattern: `ListAdapter.params.test.mjs`, `makeAdapter` with `_listCache.set('menus:x', …)`)

**Interfaces:**
- Consumes: `isShownNow`. Constructor gains optional `config.now: () => Date` (default `() => new Date()`); time zone = `configService?.getHouseholdTimezone?.(householdId) ?? 'UTC'`.

- [ ] **Step 1:** Write the test: a menu with items {always, Saturday-only, Sunday-only, season christmas}; with `now` = Sunday 2026-12-06 Pacific, `getList('menu:x')` returns always, Sunday-only, christmas and not Saturday-only; with `now` = Saturday 2026-12-05, Saturday-only appears and Sunday-only does not; the playable-resolution path (`resolvePlayables` / the method at ~line 1086, same fixture) also omits the hidden item.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Replace both `item.active === false` skips with `item.active === false || !isShownNow(item, this._visibilityCtx())`, where `_visibilityCtx()` returns `{now: this.now(), timeZone, warn: (e,d)=>this.logger?.warn?.(e,d)}`.
- [ ] **Step 4:** Run this test plus `ListAdapter.params.test.mjs`; expect PASS.
- [ ] **Step 5:** Commit `feat(lists): menus honour show_when`.

### Task 4: `show_when` survives validation and admin saves

**Files:**
- Modify: `__capabilities/content-catalog/server/embedded-list-validation.mjs` (add `show_when` to `itemFields` and `sectionFields`), `__capabilities/content-catalog/server/application/services/ListManagementService.mjs` (field map near line 33 and the section allow-list near 707: add `show_when: ['show_when','showWhen']`), `ListConfigCodec.mjs` only if the round-trip test below fails
- Test: add to the existing ListManagementService test file; new case in the codec/validation tests if present.

- [ ] **Step 1:** Write tests: validating an item with `show_when: {days:['Sunday']}` passes; an item with `show_when: 5` is rejected with the validator's existing "invalid field" style error; updating an item with `{show_when:{season:'christmas'}}` through the service and re-reading the list returns it unchanged; `ListConfigCodec` normalize→serialize keeps `show_when`.
- [ ] **Step 2:** Run; expect FAIL on the first and third.
- [ ] **Step 3:** Implement the allow-list entries (and codec passthrough if needed); validation: `show_when` must be an object whose keys are only `days`/`season`.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat(lists): show_when accepted and preserved by validation and admin saves`.

### Task 5: Merge, deploy, then reorganise the menus

**Files (data volume, via `sudo docker exec daylight-station sh -c`, backup each as `<file>.bak-<date>`):** `data/content/lists/menus/tvapp.yml` (modify), create `sunday.yml`, `sunday-ambiance.yml`, `christmas.yml`, `christmas-music.yml`, `christmas-movies.yml`.

- [ ] **Step 1:** Run the full touched specs (Tasks 1-4) and `npm run test:unit` related set; merge the branch to origin/main per normal flow; run the deploy gate (must exit 0), build, deploy. Re-run the gate after the build.
- [ ] **Step 2:** Verify every Plex id below with `node tools/cli/plex.cli.mjs verify <ids…>` (one call): 672291 672290 461309 672292 619382 374381 615293 519323 81061 672868 672867 672901 452833 776553. Drop any that do not resolve and report it.
- [ ] **Step 3:** Write `christmas-music.yml` (Classic, Choral, Gentle, Pop, Kids Christmas, Christmas Stories as `plex:<id>` Queue items), `christmas-movies.yml` (81061, 672868, 672867, 672901, 452833, 776553 as List/Queue per their type), `christmas.yml` with: Christmas Art (`art:seasonal`, Display), Ambiance (`query:christmas-ambiance`, Queue), Music (`menu:christmas-music`, List), Tabernacle Songs and Tabernacle Stories (`query:` Queue), the two Tabernacle Christmas collections, Movies & Shows (`menu:christmas-movies`, List), Christmas Eve (`list:ChristmasEve`, List, `show_when: {days: []}` replaced by a dated rule if one exists; otherwise show it all season and note the gap).
- [ ] **Step 4:** Write `sunday-ambiance.yml` from the existing ambiance configurations (read `data/household/art/ambiance.yml` and `art:sunday-ambiance` presets; one item per configuration, Display), `sunday.yml` (Scriptures `scripture:nt`, Ambiance → `menu:sunday-ambiance`, Holy Moly `plex:456598` shuffle continuous, Come Follow Me `watchlist:kidsscriptures2026`); no FHE.
- [ ] **Step 5:** Rewrite `tvapp.yml` as a whole file: remove Cooking, Science, King of Dreams, the Sunday School item and the whole "Season Content" section; add `show_when: {days:[Saturday]}` to Games, `{days:[Sunday,M]}` to FHE, `menu:sunday` (label Sunday, List, `{days:[Sunday]}`) and `menu:christmas` (label Christmas & Holidays, List, `{season: christmas}`); keep every other item and all app launchers unchanged.
- [ ] **Step 5b:** Pin: put `query:tabernacle-songs` (Queue, label Tabernacle Songs; remove the copy added earlier after Music) and Christmas Ambient first in `tvapp.yml`. Christmas Ambient = Christmas art display with Gentle Christmas (`plex:461309`) underneath. First find how an existing art item pairs music (read `art:sunday-ambiance` use in `sundayschool.yml` / `data/household/art/ambiance.yml`, and the `plex:663035;overlay:461309` overlay syntax in the Season Content section); use that mechanism. If no way to pair art with a playlist exists, stop and tell the owner rather than inventing one; ship Christmas Ambient as `query:christmas-ambiance` meanwhile.
- [ ] **Step 6:** Verify (pinned items are first and visible): `curl localhost:3111/api/v1/list/watchlist/TVApp` on Sunday (today) contains Sunday, FHE, Christmas & Holidays and not Games/Cooking/Science/King of Dreams; reload the TV (`FKB reload` via `tools/cli/fkb.cli.mjs`), open the root menu, take a `shot` and read it; open Christmas & Holidays and Sunday and read a shot of each. Report anything that did not render.
- [ ] **Step 7:** Commit the plan/status note update; tell the owner the TV was reloaded.

## Self-review
Spec coverage: removals (T5s5), Games Saturday (T5s5), Sunday submenu (T5s4-5), FHE Sun+Mon (T5s5), Christmas submenu and season rule (T1,T2,T5), shared date maths (T1), admin passthrough (T4; a dedicated editor control is deferred and noted in the design as "can show/set" only through the data/field map), Gallery/Art deferred. Calls I made: named seasons live in code, not a config file; Christmas Eve is shown all season unless a date rule exists.
