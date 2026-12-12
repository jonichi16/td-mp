# 14: Sign in and sign out across tabs

**What to build:** Sign back in with an existing Account and sign out of the current browser across its tabs.

**Blocked by:** 13 — Create an Account through email verification

**Status:** resolved

- [x] Sign-in uses case-insensitive email and password, applies configurable IP and failed sign-in limits, returns the agreed neutral credential failure, and resumes unfinished setup or opens the ready view.
- [x] Sign-out revokes the current browser session while other devices stay signed in. Clear private state and pending actions on sign-out or a confirmed Account switch, and notify tabs without a private payload.
- [x] Hide private content until the session is checked on focus or browser Back, including page restoration. Discard responses from a previous Account and offer a retry after transient session-check failure. Reconcile uncertain sign-in or sign-out from the session view.
- [x] Verify browser and API behavior for setup resumption, cross-tab sign-out, session expiry and Account switches. Establish the private-state lifecycle for subsequent tracking screens.

**Source decisions:** [Decision 04](04-private-account-access.md) · [Decision 07](07-web-api-contract.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/time-tracker-sign-in-out` at `20f4d1e`. Sign-in resumes setup or opens the ready view. The configurable defaults are 60 sign-in requests per IP and five failed attempts per email address over separate 15-minute windows. Sign-out revokes the current browser session and clears private state and pending work across its tabs. Tabs gate private content on session checks and reconcile uncertain authentication writes using the current session.

`pnpm verify` passed with six Vitest tests, one Spring Modulith test, 12 PostgreSQL integration tests, and 10 Chromium tests over Caddy HTTPS. The checks cover setup resumption, cross-tab sign-out, expiry, and Account switching.
