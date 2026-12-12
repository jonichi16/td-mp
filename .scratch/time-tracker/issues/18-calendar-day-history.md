# 18: Browse History and Daily Totals

**What to build:** Browse completed Time Entries and their Daily Totals by Calendar Day beside the Timer.

**Blocked by:** 17 — Start and stop a shared Timer

**Status:** resolved

- [x] Use the Split layout with Timer first on narrow screens and beside History on wide screens. Open History on today in the saved zone, put the total above the Time Entries, and provide date selection and adjacent-day controls.
- [x] Provide seven-day pages including zero days, the specified continuation, and the individual Account-scoped Time Entry read with its strong ETag. A missing Time Entry and one owned by another Account return the same result.
- [x] Return the whole Time Entry with each visible portion. Derive portions and totals from one consistent read, including overnight intervals, offset transitions, and dates with separate portions. Sum microseconds before dropping fractional seconds for display. Show running elapsed time separately.
- [x] After a confirmed Stop, return History to today and reload it. Preserve confirmation if that read fails, offer a refresh retry, and discard superseded History responses. Include empty and loading states and keyboard focus for retries.
- [x] Verify Calendar Day boundaries, precision, pagination, Account scope, and the responsive browser workflow.

**Source decisions:** [Decision 03](03-calendar-days-and-totals.md) · [Decision 06](06-postgresql-persistence.md) · [Decision 07](07-web-api-contract.md) · [Decision 08](08-timer-and-history-prototype.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/calendar-day-history` at `cf4b87f`. History opens on today in the saved time zone and shows each selected Calendar Day’s Daily Total above its completed Time Entries. The API derives seven days of portions and totals from one Account-scoped read, with microsecond precision and strong ETags for whole Time Entries. Confirmed Stop returns to today, keeps the save confirmation if the History refresh fails, and moves keyboard focus to the History heading on retry.

Review added coverage for a Stop confirmed after midnight when History fails to refresh and for a clipped portion whose endpoint falls on a different local date. Biome, TypeScript, the production build, 17 Vitest tests, 31 PostgreSQL integration tests, one module-boundaries test, and all 17 Chromium tests over Caddy HTTPS passed. The browser suite verified the layout at 390 px and 1280 px.
