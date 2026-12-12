# 15: Complete time-zone setup

**What to build:** Confirm a suggested IANA time zone or choose one and enter the ready tracking view.

**Blocked by:** 13 — Create an Account through email verification

**Status:** resolved

- [x] Suggest the browser’s IANA time zone when available. Allow an explicit choice, validate it server-side, and persist it for the Account.
- [x] Return the ready session view after setup and reopen that view after refresh. Resolve an uncertain save by checking the session.
- [x] Expose the Account access contract to the closed Time Tracking module. It resolves the session, requires completed setup, and supplies the internal Account ID and saved zone without a browser-supplied Account ID.
- [x] Verify the signed-out, setup-required, and ready states through browser and Spring checks. Verify the module boundary through Maven.

**Source decisions:** [Decision 03](03-calendar-days-and-totals.md) · [Decision 04](04-private-account-access.md) · [Decision 05](05-spring-module-boundaries.md) · [Decision 07](07-web-api-contract.md) · [Decision 09](09-nextjs-component-and-state.md)

## Answer

Implemented on `integration/time-tracker-initial-time-zone` at `e572b44`. People can confirm their browser’s suggested IANA time zone or choose another. Spring validates and saves the zone for the signed-in Account. The browser reads the current session after a save to show the persisted zone and reconcile uncertain outcomes. If a confirmed save is followed by a failed session read, the browser confirms the save and offers a refresh retry.

Time Tracking can resolve the internal Account ID and saved zone through `accounts.access` once setup is complete. `pnpm verify` passed with eight Vitest tests, 14 Spring integration tests, the Maven Modulith boundary check, and 12 Chromium tests over Caddy HTTPS.
