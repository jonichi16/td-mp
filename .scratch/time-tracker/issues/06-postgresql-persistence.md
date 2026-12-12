# Define PostgreSQL Persistence Rules

Type: grilling
Labels: wayfinder:grilling
Status: resolved
Blocked by: 05

## Question

Which records, database constraints, and transactions preserve the agreed Timer and Time Entry rules under retries and concurrent requests? Decide how to represent time, account ownership, and entry changes, how to support history and daily totals, and how schema migrations are owned and tested.

Follow the data ownership and transaction boundaries from [Define Spring Boot Module Boundaries](05-spring-module-boundaries.md).

## Answer

### Ownership and records

- Accounts and Time Tracking own the `accounts` and `tracking` schemas in one PostgreSQL database. Time Tracking resolves the internal Account ID and saved time zone through `accounts.access` once per request. It scopes every tracking lookup, write, and replay to that Account ID. The tracking lock row uses the Account ID as its primary key and references the Accounts record with a foreign key. Tracking records use that Account ID in their keys and references. [Spring Boot Module Boundaries](05-spring-module-boundaries.md)
- Each Timer run has a UUID and an immutable start instant. A running Timer has no stop instant or completion ID. Stop writes the stop instant and the UUID of the created Time Entry together. The completed Timer run retains those original values as the Stop outcome, including after a newer Timer starts or the Time Entry is edited or deleted.
- Each completed Time Entry has a UUID, a start and end instant, an optional description, and a version that starts at `1`. A successful edit increments the version. A successful delete removes the Time Entry from storage and history. Timer completion IDs and manual add receipts survive deletion because they have no foreign key to the editable Time Entry.
- Store accepted Start and manual add receipts for the life of the Account. Scope their action IDs by Account and operation. Each accepted Start points to the Timer it originally returned, including when a fresh Start found a running Timer. Each accepted manual add receipt records only the original Time Entry ID. An accepted action ID always returns the original outcome on reuse, even if the submitted input differs. A new submission uses a fresh action ID.

### Time and constraints

- Store interval endpoints as `timestamptz` instants at microsecond precision. Preserve the stored value of each endpoint left unchanged in an edit. Interpret manual input using the saved time zone and its rules for skipped and repeated local times. [Calendar Days and Daily Totals](03-calendar-days-and-totals.md) · [PostgreSQL date and time types](https://www.postgresql.org/docs/18/datatype-datetime.html)
- Use a partial unique index on the Account ID for Timer runs with no stop instant. Require a completed Timer run to have both an original completion ID and a stop instant strictly after its start. Require each completed Time Entry to have `start_at < end_at` and a positive version.
- Use a GiST exclusion constraint with `btree_gist` to reject overlapping completed Time Entries for the same Account. Compare Account IDs for equality and use `tstzrange(start_at, end_at, '[)')` with the overlap operator. An entry may start exactly when another ends. Check the boundary between a running Timer and a correction while holding the Account's tracking lock. [PostgreSQL range constraints](https://www.postgresql.org/docs/18/rangetypes.html#RANGETYPES-CONSTRAINT) · [PostgreSQL btree_gist](https://www.postgresql.org/docs/18/btree-gist.html)

### Write transactions

- Each tracking write runs in one `READ COMMITTED` transaction. Lazily initialize the Account's tracking lock row with `INSERT … ON CONFLICT DO NOTHING`, then acquire it with a separate `SELECT … FOR UPDATE`. Read the mutable tracking state and receipts in subsequent statements. This serializes writes for one Account and lets different Accounts write independently. Check for a replay before evaluating a new action. When the operation needs an acceptance time, take one `clock_timestamp()` sample after acquiring the lock and use it throughout the operation. [PostgreSQL transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-READ-COMMITTED) · [PostgreSQL clock functions](https://www.postgresql.org/docs/18/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT)
- For a fresh Start, return the running Timer if one exists. Otherwise start a Timer at the acceptance time, provided it is at or after the latest completed Time Entry's end. Commit the accepted Start receipt in the same transaction. For Stop, look up the requested Timer in the Account. If it is already stopped, return its original outcome. Otherwise stop it only if the acceptance time is strictly after its start, and commit the stopped Timer and its single completed Time Entry together. If the clock prevents either state change, return a retryable result and leave the Timer, Time Entries, and accepted outcomes intact. [Timer Behavior](01-timer-behavior.md)
- For an add or an edit that changes the interval, require an end at or before the acceptance time and at or before the running Timer's start, if any. Check for overlap with other completed Time Entries in that Account, excluding the entry being edited. Commit an accepted manual add and its receipt together. Compare the expected version on edits and deletes and reject a stale version or missing entry. A description-only edit keeps the existing interval, and it can proceed while a Timer is running or the clock is behind. Deletes can proceed in those cases as well. [Time Entry Corrections](02-time-entry-corrections.md)

### History and Daily Totals

- Resolve the saved zone once for the request. Use one Account-scoped query to fetch completed Time Entries overlapping the instant window for the requested Calendar Days, using the same range expression as the exclusion index. Derive both the displayed portions and Daily Totals from that result.
- Use Java's time-zone rules to intersect each elapsed interval with the actual instants belonging to each Calendar Day. Account for local date boundaries and offset transitions, including when a transition makes a date recur. Portions of the same Time Entry retain its ID, including multiple portions that belong to the same date. Add elapsed durations at stored precision and drop fractional seconds only when displaying a duration or total. Changing the saved zone regroups history from the stored instants. [Calendar Days and Daily Totals](03-calendar-days-and-totals.md) · [Java time-zone rules](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/zone/ZoneRules.html)

### Migrations and verification

- Use one ordered Flyway migration history with versioned SQL owned by the module whose schema it changes. Create the referenced Accounts table before the tracking foreign key and make `btree_gist` available before creating the exclusion constraint. Spring Boot validates and migrates the schema at startup before serving requests. Apply changes to a released schema through new migrations. [Spring Boot database initialization](https://docs.spring.io/spring-boot/how-to/data-initialization.html)
- Run the production migrations on PostgreSQL through Testcontainers in `mvn verify`. Cover a clean database and, once there is a prior release, an upgrade that preserves its data. Use independent database connections to exercise concurrent first writes, Start racing a correction, overlapping writes, repeated and stale Stops, stale entry versions, and Account isolation. Check rollback before a receipt is saved, replay after later edits or deletes, and the retryable clock cases. Verify history and Daily Totals across midnight and offset transitions, including a date with separate portions, and confirm that fractional seconds are preserved until display. [Spring Boot Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html)
- The browser's retry handling, HTTP responses, and history pagination are specified in [Define the Web and API Contract](07-web-api-contract.md). The database verification requirements feed [Define Local Development and Verification](10-development-and-verification.md).
