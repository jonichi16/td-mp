# Define Local Development and Verification

Type: grilling
Labels: wayfinder:grilling
Status: resolved
Blocked by: 06, 09

## Question

How should a contributor start the web app, backend, and PostgreSQL, and what checks should run before a change ships? Decide supported runtimes, where pnpm and Turbo coordinate Maven tasks, what Biome and TypeScript check, and which web, backend, database, and cross-app behaviors need automated coverage. Include Vitest and checks for account isolation, simultaneous Timer actions, and calendar-day totals.

Use the decisions from [Define PostgreSQL Persistence Rules](06-postgresql-persistence.md) and [Define Next.js Component and State Boundaries](09-nextjs-component-and-state.md).

## Answer

### Contributor setup

- Support Node.js 26 LTS, pnpm 12.26.0, JDK 25 LTS, Maven 3.9.x through the checked-in Maven Wrapper, and PostgreSQL 18. Pin the Node and JDK versions used by contributors and CI, the Maven distribution in the wrapper, and the PostgreSQL image used by Compose and Testcontainers. Use Docker with the Compose plugin for local services and a Docker-capable CI runner. Install workspace dependencies with `pnpm install --frozen-lockfile`. [Node.js releases](https://nodejs.org/en/about/previous-releases) · [JDK releases](https://ops.java/releases/) · [Maven Wrapper](https://maven.apache.org/tools/wrapper/index.html) · [PostgreSQL versions](https://www.postgresql.org/support/versioning/)
- From the repository root, `pnpm dev` starts PostgreSQL, Mailpit, and Caddy with Docker Compose and waits for the dependencies to be ready before running `turbo dev`. Turbo starts Next.js and Spring Boot on the host. Spring Boot applies Flyway migrations on startup. Configure Caddy to reach the host app ports through Docker and publish the local HTTPS origin at `https://localhost:8443`. Route `/api/*` directly to Spring Boot with its path intact and route page requests to Next.js. Preserve forwarded origin information, request headers, status codes, and response headers including `Set-Cookie` and `ETag`. [Compose startup](https://docs.docker.com/reference/cli/docker/compose/up/) · [Caddy local HTTPS](https://caddyserver.com/docs/running) · [Web and API contract](07-web-api-contract.md)
- Document how to trust Caddy’s development CA in the browser once, keep the CA in a local Compose volume, and use the HTTPS origin when opening the app and generating verification and reset links. Configure the local Spring profile to send to Mailpit, with SMTP on loopback port `1025` and the inbox on loopback port `8025`. Publish PostgreSQL on loopback and keep its development data in a named volume. Document how to stop the host processes with Ctrl+C and stop the containers with `docker compose stop` while retaining the data. [Mailpit Docker setup](https://mailpit.axllent.org/docs/install/docker/) · [Signup and account access](04-private-account-access.md)

### Workspace commands and CI

| Command | What it runs |
| --- | --- |
| `pnpm dev` | Compose startup followed by Turbo’s persistent, uncached app development tasks. The backend task calls the Maven Wrapper’s `spring-boot:run` goal. |
| `pnpm lint` | `biome check .` for formatting, linting, and applicable assists in supported workspace source and configuration files, including web code and tests. Respect Git ignores and exclude generated Next.js files, Maven `target` outputs, coverage, and test reports. |
| `pnpm typecheck` | The web task runs `next typegen` followed by `tsc --noEmit` to check web sources, tests, and generated Next.js route types from a fresh checkout. |
| `pnpm test` | Turbo runs `vitest run` for the web and `./mvnw verify` in `apps/backend`. The Maven task includes unit tests, Spring Modulith verification, and PostgreSQL integration tests. |
| `pnpm build` | Turbo runs the Next.js production build and delegates backend JAR packaging to the Maven Wrapper. |
| `pnpm verify` | Runs lint, typecheck, and test, builds Next.js, then runs Playwright against that build and the JAR from Maven `verify`. CI requires this command to pass on every pull request. |

- Use thin `apps/backend` workspace scripts to connect Turbo to Maven. Contributors can run `./mvnw test` or `./mvnw verify` from `apps/backend` and `pnpm --filter @tandaan/web test` for focused checks. Run type generation and the Next.js build sequentially in a checkout because both write generated output. Run the PostgreSQL-backed Maven verification and Playwright on every full verification run without relying on cached results. Fail the required gate if a required service or test suite cannot run. [Next.js type generation](https://nextjs.org/docs/app/api-reference/cli/next#next-typegen-options) · [Spring Boot module boundaries](05-spring-module-boundaries.md)

### Automated coverage

- **Web.** Use Vitest for Axios and Zod contract handling and React Testing Library with jsdom for state and components. Exercise session gating and cleanup on sign-out or Account switch, discarded responses from stale Account or History requests, Timer actions and recovery, preserved correction drafts, and independent feedback for a confirmed write followed by a failed refresh. Verify History navigation and rendering of API-provided portions, empty days, and Daily Totals, including truncation of fractional seconds at display. [Component and state boundaries](09-nextjs-component-and-state.md) · [Vitest environments](https://vitest.dev/guide/environment)
- **Spring and HTTP.** Cover session and CSRF checks, readiness after time-zone setup, authentication and private data access with two Accounts, and the status, headers, and Problem Details defined by the API. Check the ownership of Timer and Time Entry reads and writes, Account-scoped action replay, versioned edits and deletes, and History pagination. Use fixed instants and IANA zones to verify half-open Calendar Day boundaries, overnight portions, skipped and repeated local times, dates with separate portions, regrouping after a saved time-zone change, and exact elapsed totals. Check that the running Timer is excluded. [Web and API contract](07-web-api-contract.md) · [Calendar Days and Daily Totals](03-calendar-days-and-totals.md)
- **PostgreSQL.** Run production Flyway migrations with Testcontainers during Maven `verify`. Test a fresh database and add the upgrade path from the previous released schema when one exists. Use independent connections and coordinate concurrent operations to exercise first writes, simultaneous Starts, simultaneous or repeated Stops, Start racing a correction, overlapping writes, and stale versions. Assert that Starts return the same running Timer, that Stop produces exactly one Time Entry, that replay of an older Stop leaves a newer Timer running, and that one Account’s writes and receipts cannot affect another. Verify rollback of partial writes, replay after edits or deletes, retryable clock cases, and persisted precision through History and Daily Total calculation. [PostgreSQL persistence rules](06-postgresql-persistence.md) · [Spring Boot Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html)
- **Browser.** Run a small Chromium Playwright suite through Caddy over HTTPS with the built apps, a fresh PostgreSQL database, and a Mailpit inbox isolated to the run. Wait for the stack to be ready and tear it down after the run. Exercise signup and email verification, account recovery using a captured email link, sign-in, time-zone setup, a running Timer observed after refresh in a second tab, and Stop saving one entry. Add and edit a Time Entry, check the resulting History and Daily Total, then confirm deletion and the updated total. Exercise sign-out, verify that a second Account sees only its own History, and check the Timer action and correction dialog focus with a keyboard at a narrow viewport. Use the real session cookies and CSRF flow through the proxy. [Playwright web server support](https://playwright.dev/docs/test-webserver) · [Mailpit API](https://mailpit.axllent.org/docs/api-v1/)

Before opening public signup, run the production-configuration checks for delivery, link redemption, reissuing expired links, neutral responses, and rate limiting defined in [Signup and account access](04-private-account-access.md).
