# Agenda: the current week must never be unpublished at the TV

## Incident (2026-12-06, Sunday evening)

Starting FHE from the living-room TV showed "Browse published weeks" only, with the
notice "2026-11-30: This week is not published."

- The menu (`AgendaContentAdapter.getList`, route `current`) starts only the plan whose
  `week_of` equals the Monday of *today* in the series timezone. Sunday 12-06 still
  belongs to the week of 2026-11-30.
- The 2026-11-30 plan existed as a **draft, revision 0**, seeded 12-02 and never
  published. It was identical to the plan being prepared for 12-07.
- The operator then published the **2026-12-07** plan. That worked (log:
  `agenda.plan.transition state=publish`), but 12-07 is a *future* week: the TV renders it
  as "Preview only; activities cannot be started." The publish fixed nothing for tonight,
  and nothing on the admin screen said why.

Fixed by hand: 11-30 published (revision 1, `state: published`; backup in
`plans/_backups/*.bak-2026-12-06-prepublish`). The 12-07 plan is untouched and goes live
Monday.

## Root causes

1. Plans start as drafts and need a manual publish; nothing makes sure the *current*
   week is ever published.
2. A draft or missing current week is an invisible dead end on the TV: the only action
   offered is "Browse published weeks".
3. The admin UI does not tell the operator which week the TV will start right now, nor
   that a plan they just published is a future-week preview.

## Plan

### 1. Auto-publish (the requested behaviour)
A scheduled job (same scheduler that runs other hourly/daily jobs) per active series:
- Ensure a plan exists for `currentWeek` and `currentWeek + 1`; if missing, create it with
  `AgendaPlanningService.createPlan` seeded from the **latest published plan**
  (fall back to the series defaults), with a deterministic `requestId`
  (`auto-<series>-<week>`) so reruns are idempotent.
- If a plan for those weeks is still `draft`, run the existing `publishPlan`
  (full activity validation, same as a manual publish). Never touch `withdrawn`
  (draft after publish), `cancelled` or `archived` plans, and never auto-publish a
  plan the operator has edited since seeding. Mark auto-seeded plans
  (`seeded_from.auto: true`) and only auto-publish those, or any draft whose content
  equals its seed.
- Run at least daily, and also at boot, so a deploy cannot leave a gap.
- On validation failure (a Plex item gone, an app removed), do not publish. Log
  `agenda.autopublish.failed` with the reason and fall through to step 2.

### 2. The TV never dead-ends
In `AgendaContentAdapter`, when the current week has no published plan, fall back to the
most recent published plan of the series (preview-labelled "Last published: <week>")
instead of an empty menu, but start it only if the operator allows
(`series.calendar.fallback_to_last_published`, default on for FHE). The notice names the
week and why.

### 3. The operator sees it before the family does
- Admin series page: a banner "Tonight the TV starts week <currentWeek>: <state>" with a
  one-click Publish when it is a draft.
- Publishing a future-week plan shows "This plan goes live Monday <date>. This week
  (<currentWeek>) is <state>."
- Log a warning `agenda.current_week.unpublished` (series, week, state) from the
  scheduler; add it to the gate/health summary so it is visible in the log store.

### 4. Tests
- Unit: scheduler seeds missing weeks idempotently; publishes only untouched auto-seeded
  drafts; skips edited/withdrawn/cancelled; validation failure leaves a draft and logs.
- Adapter: current week draft/missing falls back per setting; future-week plan stays
  preview-only.
- Live flow (`tests/live/flow/agenda`): Sunday-before-Monday clock, no published current
  week, TV menu still offers a startable plan.

### 5. Rollout
Build in a worktree, run the agenda specs, deploy via the deploy gate. Backfill nothing:
existing plans are already correct after the manual fix.

## Open decisions for the owner
- Should a withdrawn plan ever be re-published automatically? Proposed: no.
- Fallback to last published when the week is unpublished: on by default, or only when
  the scheduler also failed? Proposed: on.
