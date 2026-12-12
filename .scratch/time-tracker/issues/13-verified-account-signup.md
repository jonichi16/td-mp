# 13: Create an Account through email verification

**What to build:** Request a verification email, choose a password through the link, and arrive at time-zone setup signed in.

**Blocked by:** 12 — Run Tandaan locally over HTTPS

**Status:** resolved

- [x] Signup and resend return neutral responses and deliver through Mailpit locally. Address comparison is case-insensitive and preserves dots and plus tags. Enforce configurable IP limits and the shared per-address defaults of one email per 60 seconds and five per hour.
- [x] Opening a link displays the password form and leaves the link usable. Tokens expire after 24 hours, are stored as digests, and stay out of logs and referrers. A successful completion invalidates outstanding verification links, and an expired link can be reissued.
- [x] Accept passwords of 15–128 characters with paste and autofill, check them against the local blocklist, and store salted Argon2id hashes. Concurrent completions create one Account and leave that Account intact.
- [x] Verification issues a PostgreSQL-backed session in `setupRequired` and replaces any current browser session. Apply the secure cookie, session expiry, session and CSRF contracts, and recover uncertain verification by reading the session.
- [x] Verify the real email-link flow, the Account and session rules, and the HTTPS cookie and CSRF round trip.

**Source decisions:** [Decision 04](04-private-account-access.md) · [Decision 05](05-spring-module-boundaries.md) · [Decision 07](07-web-api-contract.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/time-tracker-verified-signup` at `e2b0c2c`. Verification creates one Account, replaces the browser session, and opens time-zone setup. When a verification write is uncertain, the browser reads and displays the current session and offers explicit recovery actions.

`pnpm verify` passed at that commit, including eight PostgreSQL and Mailpit integration tests, the Spring Modulith check, three Vitest contract tests, and six Chromium tests over Caddy HTTPS.
