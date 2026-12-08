# Agenda module

Agenda owns recurring household series. A series planned as one program (`agenda-series/v2`) has one authored
program of rows, rules and per-date cells; the server applies the planner's commands, keeps a journal, holds
passed meetings and writes the list each screen plays per meeting date. A series still on weekly plans
(`agenda-series/v1`) keeps its weekly plans, draft and publish, until it is migrated.

- `portable/`: meeting dates, changing the meeting day, row presence, the table resolver and the program
  commands, shared by server and browser.
- `server/`: contracts, the program service, list writer, background job, migration, the admin API, the screen
  content adapter and the participant launch provider.
- `browser/admin/`: the planner (the shared Lists table with date columns) and its durable outbox; the weekly-plan
  pages for v1 series. `browser/` also holds the TV menu host.
- `cli/agenda.cli.mjs`: the `program` group (move a series onto a program), the `migration` group, and the
  `series archive|purge` and `guests purge` commands, all through the installed server.

See the [household Agenda reference](../../../__docs/reference/household/agenda.md), the
[participant launch contract](../../../__docs/reference/content/participant-launch.md) and the
[migration runbook](../../../__docs/runbooks/agenda-migration.md).
