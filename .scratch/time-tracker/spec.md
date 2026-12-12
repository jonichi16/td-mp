# Tandaan First Time-Tracking Release

Tandaan lets a person create an Account, record their time with a Timer or manual Time Entries, and review their own History and Daily Totals. Use the [Time Tracking glossary](../../GLOSSARY.md) and the resolved decisions in [Plan Tandaan’s First Time-Tracking Release](map.md). The linked tickets specify the detailed requirements.

## Account access

- A person signs up with an email address, opens the verification link, sets a password, and confirms or chooses an IANA time zone. Tracking opens after time-zone setup. Signing in resumes unfinished setup. People can change their saved time zone in settings, sign out, and recover access through their verified inbox. [Define Signup and Private Account Access](issues/04-private-account-access.md) · [Define Calendar Days and Daily Totals](issues/03-calendar-days-and-totals.md)
- Spring Boot owns sessions, CSRF checks, and authorization. It resolves the Account from the session for every tracking request, including replays. Recovery revokes the target Account’s sessions when the password changes. Signing out clears private tracking data across tabs in that browser while the Timer keeps running. [Define Signup and Private Account Access](issues/04-private-account-access.md) · [Define the Web and API Contract](issues/07-web-api-contract.md#request-path-and-session)

## Track and review time

- An Account has one running Timer shared across tabs and devices. The server timestamps Start and Stop. The Timer keeps running through refresh, browser closure, sign-out, and connection loss. A successful Stop saves one Time Entry atomically. Repeating an accepted action recovers its original outcome, and repeating Stop on an older Timer leaves a newer one running. Start and Stop require a connection. [Define Timer Behavior](issues/01-timer-behavior.md)
- A person can add missed time and edit or delete any of their completed Time Entries. Each Time Entry has a start, an end, and an optional description. A new or changed interval must end by the server’s acceptance time and at or before any running Timer’s start. It must avoid overlap with other completed Time Entries. Adjacent intervals are allowed. Edit and Delete require the version shown to the person, and Delete requires confirmation. [Define Manual Time Entries and Corrections](issues/02-time-entry-corrections.md)
- The saved time zone defines Calendar Days and interprets manual inputs. Preserve unchanged endpoints at stored precision. Identify skipped local times as invalid and ask the person to choose an occurrence when a local time repeats. Changing the saved zone regroups the original instants. [Define Calendar Days and Daily Totals](issues/03-calendar-days-and-totals.md)
- History opens on today in the Account’s saved time zone and lets the person choose another Calendar Day. Each day shows its Daily Total and the portions of completed Time Entries that fall on that date. An overnight Time Entry can appear on multiple days, and actions from any portion apply to the whole Time Entry. Sum elapsed time at full precision and drop fractional seconds at display. Show the running Timer’s elapsed time separately. [Define Calendar Days and Daily Totals](issues/03-calendar-days-and-totals.md) · [Define the Web and API Contract](issues/07-web-api-contract.md#history-endpoint)

## Tracking screen

- Use the prototype’s Split layout. Put the Timer beside History on wide screens and first on narrow screens. Keep the Timer action in a stable position and show its running or stopped state next to elapsed time. In History, show the Daily Total above the entries, provide date navigation and **Add missed time**, and give each entry **Edit** and **Delete** actions. After a confirmed Stop, return to today and refresh History. [Validate the Timer and History Workflow](issues/08-timer-and-history-prototype.md)
- Support keyboard navigation and focus restoration, loading and empty states, and recovery from session, write, and refresh failures. Preserve correction drafts on validation and conflict errors. If a write succeeds and the read that follows fails, confirm the write and offer a read retry. For uncertain writes, follow the API’s replay or reconciliation procedure. [Validate the Timer and History Workflow](issues/08-timer-and-history-prototype.md) · [Define the Web and API Contract](issues/07-web-api-contract.md#recovery-after-tracking-writes) · [Define Next.js Component and State Boundaries](issues/09-nextjs-component-and-state.md)

The Split layout is the implementation baseline. The prototype recorded browser and keyboard checks at narrow and wide widths. Participant feedback is pending. [Validate the Timer and History Workflow](issues/08-timer-and-history-prototype.md)

## UI refresh

- Use a shared visual system across tracking, signup, sign-in, verification, recovery, and time-zone setup. Keep the signed-out home useful with the email verification form and a visible Sign in link.
- Make the Timer’s elapsed time the strongest element. Keep its action in the same location through Start, Stop, and retry. Show the selected Calendar Day, saved time zone, and Daily Total directly above compact Time Entry rows with aligned durations. Keep Edit and Delete directly accessible from each row.
- Open Account settings from the tracking header. Group the saved time zone, browser-local appearance, and sign-out in one dialog. Offer System, Light, and Dark. Apply the existing private-content and keyboard focus requirements to the dialog.

## Implementation contracts

| Area | Contract |
| --- | --- |
| Spring Boot | Build one Maven application under `apps/backend`. Accounts and Time Tracking are closed Spring Modulith modules, with Time Tracking calling the `accounts.access` interface for the authenticated Account and saved time zone. [Define Spring Boot Module Boundaries](issues/05-spring-module-boundaries.md) |
| Persistence | Use PostgreSQL and Flyway. Serialize writes for each Account, enforce completed Time Entry overlap rules in the database, and keep the original outcomes of accepted actions replayable after edits or deletion. Derive History and Daily Totals from stored instants. [Define PostgreSQL Persistence Rules](issues/06-postgresql-persistence.md) |
| HTTP | Serve Next.js pages and Spring Boot `/api/*` on one HTTPS origin. Implement the specified session and CSRF flow, endpoint and response shapes, action IDs, ETags, seven-day History pages, and Problem Details. [Define the Web and API Contract](issues/07-web-api-contract.md) |
| Next.js | Render the public shell on the server and load private data in the browser after the session check. Use Axios and Zod for the API, Zustand for shared tracking interactions, next-themes for appearance, and shadcn/ui, Tailwind CSS, and lucide-react for controls and layout. [Define Next.js Component and State Boundaries](issues/09-nextjs-component-and-state.md) |

## Verification and launch

- `pnpm dev` starts PostgreSQL, Mailpit, and Caddy with Compose and runs Next.js and Spring Boot on the host. `pnpm verify` is the pull request gate for Biome, TypeScript, Vitest, Maven verification with real PostgreSQL, production builds, and Chromium Playwright through Caddy over HTTPS. The verification ticket defines the toolchain, commands, and suite coverage. [Define Local Development and Verification](issues/10-development-and-verification.md)
- Verify Account isolation with two Accounts, concurrent Timer actions and retry safety, stale Time Entry corrections, Calendar Day and daylight-saving boundaries, Daily Totals, and the browser flow from signup through tracking and corrections. [Define Local Development and Verification](issues/10-development-and-verification.md#automated-coverage)
- Before public signup opens, select the production SMTP relay and verified sender. Set production IP and failed sign-in limits, apply the shared per-address email limits, and verify delivery, link redemption and reissue, neutral responses, and throttling in the production configuration. [Define Signup and Private Account Access](issues/04-private-account-access.md#launch-protections-and-email-delivery) · [Define Production Signup Configuration](issues/11-production-signup-configuration.md)

## Deferred features

Shared team workspaces, project-based tracking, Timer Pause, Resume and Discard, offline writes, and live updates across open tabs are outside the first release. [Plan Tandaan’s First Time-Tracking Release](map.md#out-of-scope) · [Define Timer Behavior](issues/01-timer-behavior.md)
