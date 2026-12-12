# Tandaan

## Local development

Use Node.js 26.14.0, pnpm 12.26.0, and Temurin JDK 25.0.5.1+2. The repository pins Node in `.node-version`, pnpm in `package.json`, and Java in `.sdkmanrc`. The checked-in Maven Wrapper downloads Maven 3.9.16. Start Docker with the Compose plugin before running the workspace commands.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Turbo starts Next.js and Spring Boot on the host after Compose reports PostgreSQL, Mailpit, and Caddy healthy. Spring Boot runs Flyway on startup. Open [Tandaan](https://localhost:8443) through Caddy so pages and the API share the same HTTPS origin.

On the first run, copy Caddy’s development CA certificate from the running container.

```sh
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./tandaan-local-ca.crt
```

Import the certificate into your browser’s trusted CA store, or your OS trust store if the browser uses it, then reload Tandaan. The `caddy-data` volume keeps the CA stable across restarts. If you set `TANDAAN_HTTPS_PORT`, `pnpm dev` prints the published HTTPS origin and uses it for verification and recovery links.

Open the [Mailpit inbox](http://localhost:8025) to view local mail. The backend uses Mailpit SMTP on `127.0.0.1:1025`. PostgreSQL is on `127.0.0.1:5432` and retains development data in the `postgres-data` volume. To shut down, press Ctrl+C in the `pnpm dev` terminal and run `docker compose stop` to stop the containers while retaining the volumes.

Signup, verification resend, and password reset share an allowance of one link email per address every 60 seconds and five per rolling hour by default. Set `TANDAAN_EMAIL_ADDRESS_COOLDOWN`, `TANDAAN_EMAIL_ADDRESS_WINDOW`, and `TANDAAN_EMAIL_ADDRESS_MAX_REQUESTS` to change that allowance.

Verification and password reset each allow 30 requests per IP in one hour by default. Configure the verification limit with `TANDAAN_SIGNUP_IP_MAX_REQUESTS` and `TANDAAN_SIGNUP_IP_WINDOW`, and the reset limit with `TANDAAN_PASSWORD_RESET_IP_MAX_REQUESTS` and `TANDAAN_PASSWORD_RESET_IP_WINDOW`. Use durations such as `60s` or `1h`. The backend uses the client address forwarded by Caddy. Route public traffic through the proxy.

For deployment settings and the checks to run before opening signup, see [Verify production signup and recovery](docs/production-signup-verification.md).

## Workspace checks

| Command          | Checks or output                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`      | Biome formatting, linting, and assists                                                                                          |
| `pnpm typecheck` | Next.js route type generation followed by TypeScript checking                                                                   |
| `pnpm test`      | Vitest and Maven verification, including Spring Modulith and PostgreSQL 18.6 via Testcontainers                                 |
| `pnpm build`     | Next.js production build and an executable Spring Boot JAR                                                                      |
| `pnpm verify`    | Lint, typecheck, tests, the production web build, and a Chromium smoke test through Caddy using that build and the verified JAR |

Install Playwright’s Chromium before running the full pull-request check. On Linux, use `playwright install --with-deps chromium` if the system libraries are missing.

```sh
pnpm --filter @tandaan/web exec playwright install chromium
pnpm verify
```

Verification requires Docker for Testcontainers and for the browser smoke test’s temporary Compose project. The smoke test starts with a fresh PostgreSQL volume, Mailpit instance, and Caddy CA, and removes them after the test. It uses host ports 13000 and 18080 for the built apps.

Use `pnpm --filter @tandaan/web test` for focused web tests, or run `./mvnw test` and `./mvnw verify` from `apps/backend`. In GitHub branch protection or a ruleset, require the `pnpm verify` job from the Verify workflow.
