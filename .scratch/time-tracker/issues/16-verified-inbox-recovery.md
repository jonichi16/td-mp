# 16: Recover access through a verified inbox

**What to build:** Reset a password through the verified inbox, then sign back in with the new password.

**Blocked by:** 14 — Sign in and sign out across tabs

**Status:** resolved

- [x] Reset requests return a neutral response and send only to the saved verified address. Apply the shared verification and reset email allowance and configurable IP limits.
- [x] Opening a link leaves it usable. A reset link expires after 30 minutes and can be reissued. Successful redemption consumes outstanding reset links, applies the signup password policy, and sends confirmation.
- [x] Commit the password replacement and all target Account session revocations together, including when sign-in races reset. Require fresh sign-in to that Account and preserve a browser session belonging to a different Account.
- [x] Handle an uncertain reset through the agreed sign-in or fresh-link flow. Verify delivery and redemption through Mailpit and session revocation through browser and database-backed tests.

**Source decisions:** [Decision 04](04-private-account-access.md) · [Decision 05](05-spring-module-boundaries.md) · [Decision 07](07-web-api-contract.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/time-tracker-verified-inbox-recovery` at `d562b9c`. Reset requests use the saved verified inbox and share a configurable email allowance with verification. The separate reset IP limit defaults to 30 requests per hour. Reset links expire after 30 minutes. Redemption replaces the password, consumes outstanding links, and revokes the target Account’s sessions in one transaction, then sends confirmation. After an uncertain response, the browser checks the session and offers sign-in with the new password or a fresh link.

`pnpm verify` passed with 8 Vitest tests, one Spring Modulith test, 20 PostgreSQL and Mailpit integration tests, and 14 Chromium tests over Caddy HTTPS. The database tests coordinate sign-in and reset at the Account row lock. The browser tests cover Mailpit delivery, session revocation, recovery after a lost response, and preservation of another Account’s session.
