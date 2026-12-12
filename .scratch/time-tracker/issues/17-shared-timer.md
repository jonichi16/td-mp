# 17: Start and stop a shared Timer

**What to build:** Start one Account-wide Timer, see it after refresh or in another tab, and stop it to save one Time Entry.

**Blocked by:** 15 — Complete time-zone setup

**Status:** resolved

- [x] Keep the Timer action in a stable position with a running or stopped label next to elapsed time. Refresh on open, on focus after the session check, and after actions. A running Timer survives browser closure, sign-out, and connection loss.
- [x] Resolve the ready Account through the session for every read, write, and replay. Enforce one running Timer per Account and the documented database constraints. Serialize each Account’s writes and use one database acceptance timestamp after locking.
- [x] Commit the stop, its original outcome, and exactly one completed Time Entry atomically. Replaying accepted Start or Stop returns the original outcome. An older Stop leaves a newer Timer running. Clock failures leave state intact.
- [x] Handle uncertain actions with the same action or Timer identifier. Keep write confirmation distinct from refresh feedback and require a connection for Start and Stop.
- [x] Verify production migrations and concurrent first writes, Starts and Stops, rollback, retryable clock cases, and two-Account isolation against PostgreSQL. Verify the second-tab and Stop flows through HTTPS in Chromium.

**Source decisions:** [Decision 01](01-timer-behavior.md) · [Decision 05](05-spring-module-boundaries.md) · [Decision 06](06-postgresql-persistence.md) · [Decision 07](07-web-api-contract.md) · [Decision 08](08-timer-and-history-prototype.md) · [Decision 09](09-nextjs-component-and-state.md) · [Decision 10](10-development-and-verification.md)

## Answer

Implemented on `integration/time-tracker-shared-timer` at `43c086d`. Each ready Account can run one shared Timer that remains available across tabs and browser sessions. PostgreSQL serializes each Account’s writes, persists accepted action outcomes for replay, and commits a successful Stop with exactly one completed Time Entry. The browser refreshes the Timer after session checks and actions, and retries an uncertain action with its original identifier.

Lint, TypeScript checking, the production build, 13 Vitest tests, one Spring Modulith test, and 28 PostgreSQL integration tests passed. Both Timer cases passed in Chromium through Caddy HTTPS, including refresh on focus and writes with real CSRF protection. The full serial Chromium run passed 15 of 16 cases. A pre-existing cross-tab account verification case timed out and passed on its isolated retry.
