# 19: Add missed time

**What to build:** Add a completed Time Entry from History and see the affected Daily Totals update.

**Blocked by:** 18 — Browse History and Daily Totals

**Status:** resolved

- [x] Open Add missed time from History with keyboard focus inside the dialog and restore focus on close. Accept start and end to the second and an optional description.
- [x] Resolve the form’s local times in the saved zone. Identify skipped times, ask which UTC offset to use for repeated times, and keep the draft for zone changes or other validation failures.
- [x] Reject reversed, future, overlapping, and running-Timer-conflicting intervals at acceptance. Permit adjacent, old, and overnight intervals. Serialize writes and commit the accepted receipt with the Time Entry.
- [x] Retry an uncertain Add with the same action ID and original submission. On a confirmed Add refresh the selected day, discard older cached pages, and offer a separate read retry if needed.
- [x] Verify timing and conflict feedback, Account-scoped replay, concurrent Add and Timer writes, and the browser Add flow.

**Source decisions:** [Decision 02](02-time-entry-corrections.md) · [Decision 03](03-calendar-days-and-totals.md) · [Decision 06](06-postgresql-persistence.md) · [Decision 07](07-web-api-contract.md) · [Decision 08](08-timer-and-history-prototype.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/add-missed-time` at `08e6113`. History has a keyboard-accessible Add missed time dialog. It preserves drafts when validation fails or the saved zone changes, identifies skipped times, and asks which UTC offset to use for repeated times. PostgreSQL serializes Add with Timer writes and commits the new Time Entry with its Account-scoped replay receipt. A confirmed save refreshes the selected Calendar Day, drops superseded History data, and offers a separate refresh retry on read failure.

Review added checks for a zone change while Add waits for the Account lock, a History refresh after midnight, and concurrent Add and Start. Biome, TypeScript, the production build, 19 Vitest tests, 38 PostgreSQL integration tests, and the module-boundaries test passed. All 19 Chromium tests passed through Caddy HTTPS with one worker and a 90-second per-test timeout for that run.
