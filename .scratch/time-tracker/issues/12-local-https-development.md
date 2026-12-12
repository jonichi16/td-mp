# 12: Run Tandaan locally over HTTPS

**What to build:** Open Tandaan’s signed-out shell on the local HTTPS origin and verify the same browser can reach the Spring Boot API through Caddy.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [x] `pnpm dev` waits for Compose PostgreSQL, Mailpit, and Caddy, then starts Next.js and Spring Boot on the host through Turbo. The local origin is `https://localhost:8443`, and the contributor instructions cover CA trust, the Mailpit inbox, and shutdown with data retained.
- [x] Caddy serves pages and routes `/api/*` to Spring Boot on the same origin, preserving the path, forwarded origin, and contract headers. The browser loads the signed-out session view from a neutral server-rendered shell.
- [x] Pin the contributor and CI toolchain and wire the Maven Wrapper, Flyway startup, and Spring Modulith verification into the Maven application. Verify the signed-out session contract and startup against real PostgreSQL.
- [x] Wire the documented workspace commands and required pull-request gate. From a fresh checkout, `pnpm verify` runs Biome, web type generation and TypeScript, Vitest, Maven verification with PostgreSQL, production builds, and an uncached Chromium smoke test against the built apps through Caddy. Required suites fail the gate when unavailable. Hosted enforcement remains pending.

**Source decisions:** [Decision 10](10-development-and-verification.md) · [Decision 05](05-spring-module-boundaries.md) · [Decision 07](07-web-api-contract.md) · [Decision 09](09-nextjs-component-and-state.md)

## Answer

Implemented on `integration/time-tracker-local-https` at `97d9e89`. A clean-checkout run of `pnpm verify` passed before review, and the full command passed again after the review fixes.

The pull-request workflow invokes the same `pnpm verify` command tested locally. Hosted enforcement remains pending because this checkout has no Git remote configured. The contributor README explains how to require the `pnpm verify` check in GitHub branch protection or a ruleset. [Contributor README](../../../README.md)
