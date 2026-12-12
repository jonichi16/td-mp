# 22: Change the saved time zone

**What to build:** Change the Account’s saved time zone in settings and review History and any open correction draft in the new zone.

**Blocked by:** 21 — Edit a completed Time Entry

**Status:** resolved

- [x] Save a valid IANA time zone in Account settings and read the session when the save outcome is uncertain.
- [x] Regroup History and recalculate Daily Totals using original Time Entry instants. Discard old pages and restart pagination in the new zone. Reject stale continuations with the current zone.
- [x] Keep a correction draft available for review if its zone changes. Reject stale local-time submissions with the current zone and let the person review the draft before resubmitting.
- [x] Verify that a time-zone change moves portions and totals correctly across Calendar Days, including an offset transition, and that stale responses and submissions receive the specified treatment.

**Source decisions:** [Decision 03](03-calendar-days-and-totals.md) · [Decision 06](06-postgresql-persistence.md) · [Decision 07](07-web-api-contract.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/change-saved-time-zone` at `4267449`. People can change the Account’s saved IANA time zone in Account settings. If a save response is lost, Tandaan checks the session. A later successful session check can confirm the save, and subsequent zone changes keep that outcome settled.

History discards the old pages and regroups the original Time Entry instants and Daily Totals in the new zone. A stale History continuation or stale local-time submission returns `409 time-zone-changed` with the current zone. Open correction drafts stay available for review before resubmission.

Biome, TypeScript, the Turbopack production build, 35 Vitest tests, 44 Maven checks, and 22 Chromium tests through Caddy HTTPS passed. The browser run used two workers, a temporary 20-second assertion timeout, and a temporary 90-second test timeout.
