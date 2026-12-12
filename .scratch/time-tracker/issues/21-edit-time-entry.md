# 21: Edit a completed Time Entry

**What to build:** Correct the whole Time Entry from any History portion while preserving untouched timestamp precision.

**Blocked by:** 19 — Add missed time

**Status:** resolved

- [x] Offer Edit on each entry and reuse the Add local-time controls. Support editing manual and Timer-created entries, including clearing the description. Restore focus on dialog close.
- [x] Apply the concrete ETag shown to the person and increment the version on success. Keep omitted endpoints at stored microsecond precision. Allow description-only edits while a Timer runs or the server clock is behind.
- [x] Validate changed intervals and preserve the draft after validation, zone, or version errors. After an uncertain edit read the current entry first, reconcile matching values, and require confirmation before retrying against a newer version.
- [x] After a confirmed edit, refresh the selected day and discard cached History pages while keeping save confirmation independent of read failures.
- [x] Verify stale edits, precise untouched endpoints, replay of original accepted outcomes after edits, and the browser Edit flow with updated Daily Totals.

**Source decisions:** [Decision 02](02-time-entry-corrections.md) · [Decision 03](03-calendar-days-and-totals.md) · [Decision 06](06-postgresql-persistence.md) · [Decision 07](07-web-api-contract.md) · [Decision 08](08-timer-and-history-prototype.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/edit-time-entry` at `9089b0d`, based on the completed Delete integration branch. People can edit the whole Time Entry from any History portion. The editor shares Add's local-time controls and returns keyboard focus to the initiating portion when it is available. The API checks the displayed ETag, increments the version, and preserves the exact stored instant of each omitted endpoint. Description-only edits can proceed during a running Timer or clock rollback. The original Add and Stop outcomes remain replayable after an edit.

Validation and conflicts preserve the draft. The editor reads the current Time Entry after an uncertain save, requires an explicit occurrence for repeated local times, and asks for confirmation before retrying against a newer version. A confirmed edit refreshes the selected Calendar Day and discards cached pages. The save confirmation remains visible if that refresh fails.

Biome, TypeScript, the standard Turbopack production build, 32 Vitest tests, 44 Maven checks, and all 21 Chromium tests through Caddy HTTPS passed. The Maven checks included competing edits with the same ETag and replay after corrections. The browser run used two workers and a temporary 90-second test timeout.
