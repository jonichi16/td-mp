# Define Spring Boot Module Boundaries

Type: grilling
Labels: wayfinder:grilling
Status: resolved
Blocked by: 02, 03, 04

## Question

Which capabilities belong together in the Spring Boot modular monolith, and which interfaces may other modules call? Decide ownership of the Timer, Time Entries, daily totals, and account integration, where transactions begin, and how package structure and the Maven build enforce the boundaries in one backend deployment.

Use the decisions from [Define Timer Behavior](01-timer-behavior.md), [Define Manual Time Entries and Corrections](02-time-entry-corrections.md), [Define Calendar Days and Daily Totals](03-calendar-days-and-totals.md), and [Define Signup and Private Account Access](04-private-account-access.md).

## Answer

### Ownership and Account access

- **Accounts** owns signup, email verification, sign-in, recovery, sign-out, credentials, sessions, Account setup, and the saved time zone.
- **Time Tracking** owns the Timer, Time Entries, tracking retry outcomes, history, and Daily Totals. Keeping Timer actions and Time Entry corrections together lets one module enforce their shared interval rules.
- Time Tracking calls the Accounts interface exposed in `accounts.access` once before each tracking use case. Accounts resolves the authenticated server-side session, checks that time-zone setup is complete, and returns the internal Account ID and saved time zone for that request. Time Tracking uses the resolved ID to scope every read, write, and retry lookup. A Time Entry owned by another Account is handled the same as a missing entry.
- Each module queries and updates its own records through its own persistence code in the shared PostgreSQL database. Time Tracking stores the internal Account ID as its ownership key.

### Transactions and history

- Each write transaction begins in the owning module's application use case. Accounts commits a password reset and the revocation of all existing sessions together, including when reset and sign-in overlap.
- Time Tracking handles each Start, Stop, add, edit, or delete in one transaction. An accepted Start saves its retry outcome with the Timer state. Stop ends the Timer, saves exactly one Time Entry, and saves the original Stop outcome atomically. Replaying Stop returns that outcome even if the Time Entry was later edited or deleted.
- Time Entry corrections check the current running Timer and overlapping Time Entries inside the same transaction as the write. Edits and deletes also enforce the Time Entry version the person saw. [Define PostgreSQL Persistence Rules](06-postgresql-persistence.md) specifies the schema, constraints, concurrency mechanism, and migrations.
- A history result uses the saved time zone resolved for that request and one consistent view of completed Time Entries. Time Tracking uses that view to calculate both the displayed portions and Daily Totals. If the saved time zone changes while a history request is in flight, the next request uses the new zone.

### Packages and Maven

- Use one Maven project under `apps/backend` that produces one executable Spring Boot JAR. Place the application bootstrap in the common Java package, with `accounts` and `tracking` directly below it as closed Spring Modulith modules.
- Keep each module's HTTP controllers, use cases, domain logic, and persistence code in internal subpackages. Keep the module base packages free of public application types. `accounts.access` is the `access` named interface and contains only the Account access contract and the types it exposes. Time Tracking's sole allowed dependency is `accounts::access`. Accounts has an explicit empty allowlist, and Time Tracking exposes no interface to other Java modules. [Spring Modulith fundamentals](https://docs.spring.io/spring-modulith/reference/fundamentals.html)
- Run a Spring Modulith architecture test using `ApplicationModules.of(...).verify()` in the normal Maven test lifecycle. `mvn verify` must fail on module cycles, references to another module's internal Java types, and undeclared cross-module dependencies. [Spring Modulith verification](https://docs.spring.io/spring-modulith/reference/verification.html)
