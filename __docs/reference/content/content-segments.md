# Content Segments

Admin › Content › Content Segments (`/admin/content/segments`) edits where the pieces
of a surround recording start and end. You can also add pieces and group them.
It writes the recording's sidecar (`data/content/surround/<folder>/<file>.yml`) and its
work (`data/content/library/<domain>/…/<work>.yml`) together. Those files stay the single
source of truth: the Tabernacle Songs shuffle (`surround-segments` saved query) and the
surround playback store read them unchanged.

## Using it

- The library lists each sidecar folder with its recordings: segment count, verified /
  derived / guessed counts, and a read-only reason if there is one.
- In the editor, select a row to put that piece in hand. The strip windows to it, with the
  waveform, its handles, and its neighbours as bands.
- Keys:
  - Space plays or pauses. P plays the cut.
  - I and O set the in and out points at the playhead, in hundredths.
  - ← and → seek 1 s; with Shift, 5 s.
  - Shift+Home and Shift+End snap the active handle to the nearest Plex chapter mark.
  - Delete removes the piece, after a confirm.
- With nothing in hand, I then O marks a range, and Enter adds a piece there
  (`kind: song`, `verified`). Focus then moves to its name.
- To group pieces, Shift-click a run of them, then press Group. Each group header has
  Ungroup and Rename. Only pieces play; a group is a label.
- A piece whose in or out you set by hand is saved as `confidence: verified`, unless you
  choose a confidence yourself. Verified and derived pieces join the shuffle.

## What a save does

- **Comments and layout are kept.** The YAML is edited at the token level (`yaml` CST), so
  every comment, key order and flow style is kept. Saving an unchanged recording is
  byte-identical.
- **Span comments record the edit.** An edited span keeps its comment and gets
  ` · hand-set YYYY-MM-DD` appended. A new span is commented
  `# hand-set YYYY-MM-DD (Content Segments)`.
- **Renumbering.** `n` is renumbered in play order. Shuffle ids are `<contentId>#<n>`.
  Nothing reads them back to a specific piece; the play ledger describes them by the
  recording only.
- **Checked before writing.** The writer re-reads its own output for both files before
  anything is written. The sidecar is always rewritten, so the playback store's mtime
  check refreshes.
- **Backups.** Both originals go to
  `data/content/surround/_backups/segments/<date>/` first. Backups older than 30 days
  are pruned.
- **Atomic write.** Each file is written to a hidden temp file and renamed into place, the
  sidecar first. If the work file's rename fails, the sidecar is restored.
- **Refused saves.** A save is refused with 409 `changed` if either file changed since it
  was loaded, and the page keeps your edits. Saves are serialized, so a double-click or a
  second tab gets a clean 409.

## Read-only and refused cases

- **Opens read-only:**
  - sidecars timed with `starts:` / `musicEndsAt:` (classical, drama);
  - inline `parts:`;
  - `parts:`/`scenes:` works;
  - a span count that differs from the segment count;
  - a malformed span or confidence entry;
  - `sequence:`-only sidecars, which are not listed at all.
- **Shared works:** a work used by more than one sidecar (a top-level `work:` or a
  `- work:` in another sidecar's `parts:`) allows time and field edits only. Adding,
  deleting and grouping are disabled.

## Waveform

`GET /api/v1/admin/content/segments/peaks` serves peaks for a window of the recording, at
most 450 s per request.

- **First request:** one niced ffmpeg pass reads the recording's audio through Plex. Only
  one extraction runs app-wide at a time. While it runs, the request returns 202 and the
  page polls.
- **Cache:** one byte per 5 ms, stored in `media/content-segments/peaks/`. The file name
  carries the Plex part's `updatedAt`, so a replaced file gets new peaks.
- **Load on Plex:** the first open of a recording reads its whole file from Plex. Do that
  when nobody is watching.

## API

`/api/v1/admin/content/segments`:

| Method | Path | Returns |
|---|---|---|
| GET | `/folders` | the recordings in each folder |
| GET | `/recording?folder=&file=` | `{ model, versions, kinds, sharedBy, chapters, duration, … }` |
| PUT | `/recording?folder=&file=` | send `{ versions, model }`; returns the same as GET, or 409 `changed` / `shared-work`, 400 `invalid` / `unsupported`, 422 `unreadable` |
| GET | `/peaks?contentId=&from=&to=` | the waveform window, or 202 while it is being extracted |

## Code

| Area | Where |
|---|---|
| Model and validation | `shared/contracts/content-segments/editModel.mjs`, `__capabilities/content-catalog/server/domain/services/segmentEdit.mjs` |
| Writer | `__capabilities/content-catalog/server/adapters/persistence/` (`YamlSurroundSegmentWriter.mjs`, `segmentFileEdit.mjs`, `yamlCstEdit.mjs`) |
| Peaks | `__app_modules/media/media/server/adapters/segments/PlexRecordingPeaks.mjs` |
| Router | `__capabilities/content-catalog/server/api/admin/contentSegments.mjs` |
| Page | `frontend/src/modules/Admin/ContentSegments/` |
| Shared with Content filter | `frontend/src/modules/Admin/shared/media/` (RangeEditor, Waveform, Playhead, marks, PeaksContext) |
