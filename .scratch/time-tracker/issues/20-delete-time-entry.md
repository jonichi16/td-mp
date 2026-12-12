# 20: Delete a completed Time Entry

**What to build:** Confirm deletion of a completed Time Entry from any History portion and see affected totals update.

**Blocked by:** 18 — Browse History and Daily Totals

**Status:** resolved

- [x] Offer Delete on each entry, confirm deletion of the whole Time Entry, and restore keyboard focus to an appropriate History control after the dialog closes.
- [x] Require the concrete ETag shown to the person. Reject a stale version and scope the operation to the ready Account. A running Timer may continue while a Time Entry is deleted.
- [x] After an uncertain delete, read the Time Entry first. Report an already-absent entry, reuse the original tag when the version is unchanged, and require confirmation before retrying against a newer version.
- [x] Refresh the selected day and discard cached History pages on confirmation. Preserve the confirmation if the read fails and offer a refresh retry.
- [x] Verify stale and cross-Account deletes, full removal of overnight portions, original Stop replay after deletion, and the browser confirmation and Daily Total update.

**Source decisions:** [Decision 02](02-time-entry-corrections.md) · [Decision 06](06-postgresql-persistence.md) · [Decision 07](07-web-api-contract.md) · [Decision 08](08-timer-and-history-prototype.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/delete-time-entry` at `8ae7bc0`. People can confirm deletion of a whole Time Entry from any History portion. Closing the dialog restores keyboard focus in History. The API requires the displayed strong ETag and scopes deletion to the ready Account. A running Timer can continue, and accepted Stop actions remain replayable after deletion. After an uncertain outcome, the browser reads the entry to report an already-absent entry, retry with the original tag when the version matches, or ask for confirmation against the newer version. A confirmed delete refreshes the selected Calendar Day and discards cached History pages. If the refresh fails, the confirmation stays visible and History offers a refresh retry.

Review kept Delete available for other entries while one entry’s outcome needed reconciliation and added a regression test. Verification passed Biome, TypeScript, the production build, 23 Vitest tests, 39 PostgreSQL integration tests and one Spring Modulith test under Maven, and all 20 Chromium tests through the standard Caddy HTTPS smoke workflow. Maven ran offline with `-XX:ActiveProcessorCount=2`, Vitest used `--maxWorkers=2`, and the production build used `RAYON_NUM_THREADS=2`. Playwright used its default two workers and standard timing.
