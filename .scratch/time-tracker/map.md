# Plan Tandaan’s First Time-Tracking Release

Labels: wayfinder:map

## Destination

An implementation-ready specification for a simple web time tracker. People can sign up, start and stop a Timer, add missed time manually, edit or delete their private Time Entries, and review entries by day with optional descriptions and daily totals.

[First-release implementation specification](spec.md)

## Notes

- Use the existing pnpm workspace with Next.js for the web app, a Spring Boot modular monolith built with Maven, and PostgreSQL for persistence. The repo already has a Next.js starter and root Turbo and Biome configuration.
- The requested web stack includes Axios, Zod, Zustand, next-themes, shadcn/ui, lucide-react, Tailwind CSS, and Vitest. Turbo is available for workspace orchestration.
- Use the [Time Tracking glossary](../../GLOSSARY.md) for domain terms. Apply grilling and domain-modeling when working through product decisions.

## Decisions so far

<!-- Add a link and one-line summary for each resolved decision ticket. -->

- Each account can run one shared Timer at a time. It keeps running across browser sessions, repeated actions are safe, and a successful Stop saves one Time Entry. [Define Timer Behavior](issues/01-timer-behavior.md)
- People can add, edit, and delete their own completed Time Entries. New and changed intervals must end by the current server time and avoid overlaps with other entries or a running Timer. [Define Manual Time Entries and Corrections](issues/02-time-entry-corrections.md)
- The saved account time zone defines history and Daily Totals. Changing it regroups history, and overnight Time Entries contribute elapsed time to each affected date. [Define Calendar Days and Daily Totals](issues/03-calendar-days-and-totals.md)
- Spring Boot owns public signup, email verification, recovery, and PostgreSQL-backed sessions. Tracking unlocks after time-zone setup, and every tracking request is scoped to the signed-in Account. [Define Signup and Private Account Access](issues/04-private-account-access.md)
- Accounts and Time Tracking own their data and transactions. Time Tracking uses `accounts.access` to resolve the signed-in Account and time zone, and `mvn verify` checks the module boundaries in one Spring Boot project. [Define Spring Boot Module Boundaries](issues/05-spring-module-boundaries.md)
- PostgreSQL serializes tracking writes per Account, enforces completed-entry overlap rules, and keeps accepted action outcomes replayable after edits or deletions. History derives Daily Totals from stored instants, and Flyway migrations are verified against PostgreSQL. [Define PostgreSQL Persistence Rules](issues/06-postgresql-persistence.md)
- The browser uses a same-origin Spring Boot API with session and CSRF checks, replayable Timer and Add actions, versioned corrections, structured errors, and seven-day history pages. [Define the Web and API Contract](issues/07-web-api-contract.md)
- Keep the Timer and History in one responsive view, with the Daily Total above the selected day’s entries, direct correction actions, and recovery feedback that preserves drafts. [Validate the Timer and History Workflow](issues/08-timer-and-history-prototype.md)
- Next.js renders the shell and public content. The browser checks the session, reads and refreshes private data through Axios and Zod, and uses a tracking-screen Zustand store for shared interaction state. [Define Next.js Component and State Boundaries](issues/09-nextjs-component-and-state.md)
- Run Next.js and Spring Boot on the host with PostgreSQL, Mailpit, and Caddy in Compose. Require Biome, TypeScript, production builds, Vitest, Maven verification against PostgreSQL, and Playwright Chromium on each pull request. [Define Local Development and Verification](issues/10-development-and-verification.md)
- Configure and test production email and signup limits before public signup opens. [Define Production Signup Configuration](issues/11-production-signup-configuration.md)
- Tandaan’s signed-out shell and API run on the same local HTTPS origin through Caddy. The verification gate passes locally, and hosted enforcement is pending. [Run Tandaan locally over HTTPS](issues/12-local-https-development.md#answer)
- People can request a verification email, create an Account through the link, and arrive at time-zone setup signed in. The email flow passes through Mailpit and Caddy in the verification gate. [Create an Account through email verification](issues/13-verified-account-signup.md#answer)
- People can sign back in and resume setup, and signing out clears private state across the browser’s tabs while other devices stay signed in. [Sign in and sign out across tabs](issues/14-sign-in-and-sign-out.md#answer)
- People can confirm or choose their time zone and reopen the ready view after refresh. Time Tracking resolves the ready Account and saved zone through `accounts.access`. [Complete time-zone setup](issues/15-initial-time-zone-setup.md#answer)
- People can reset a password through their verified inbox. Redemption revokes the target Account’s sessions in the same transaction as the password change and requires fresh sign-in. [Recover access through a verified inbox](issues/16-verified-inbox-recovery.md#answer)
- Each ready Account can start one shared Timer, see it across tabs and sessions, and stop it to save exactly one Time Entry. Accepted actions can be replayed safely. [Start and stop a shared Timer](issues/17-shared-timer.md#answer)
- History shows each Calendar Day’s Daily Total and completed Time Entry portions beside the Timer. A confirmed Stop returns to today in the saved time zone and keeps its confirmation if History needs a refresh retry. [Browse History and Daily Totals](issues/18-calendar-day-history.md#answer)
- People can add missed time from History using their saved time zone. A lost save response can be replayed safely, and a confirmed Add refreshes the selected day’s Daily Total. [Add missed time](issues/19-add-missed-time.md#answer)
- People can confirm deletion of a whole Time Entry from any History portion. A confirmed delete refreshes the selected Calendar Day’s Daily Total, and an uncertain outcome is checked against the current entry before a retry. [Delete a completed Time Entry](issues/20-delete-time-entry.md#answer)
- People can edit a whole Time Entry from any History portion. Edits use the displayed version, preserve untouched timestamp precision, and refresh the selected Calendar Day’s Daily Total after confirmation. [Edit a completed Time Entry](issues/21-edit-time-entry.md#answer)
- People can change the Account’s saved time zone in settings. History and Daily Totals regroup from the original Time Entry instants, and open correction drafts stay available for review in the new zone. [Change the saved time zone](issues/22-change-saved-time-zone.md#answer)

## Not yet specified

- Any workflow changes surfaced by participant walkthroughs of the Timer and Time Entry prototype.

## Out of scope

- Shared team workspaces and project-based tracking for the first release.
- Building and deploying the application during this planning effort.
