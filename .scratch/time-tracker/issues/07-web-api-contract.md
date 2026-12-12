# Define the Web and API Contract

Type: grilling
Labels: wayfinder:grilling
Status: resolved
Blocked by: 02, 03, 04

## Question

What is the contract between Next.js and Spring Boot for account access, Timer actions, corrections, and history? Decide the request path from browser to backend, where session handling takes place, how clients recover from failed or repeated writes, and how to specify validation errors, response shapes, and history pagination.

Use the decisions from [Define Timer Behavior](01-timer-behavior.md), [Define Manual Time Entries and Corrections](02-time-entry-corrections.md), [Define Calendar Days and Daily Totals](03-calendar-days-and-totals.md), and [Define Signup and Private Account Access](04-private-account-access.md).

## Answer

### Request path and session

- Serve Next.js pages and the Spring Boot API on one HTTPS origin. The reverse proxy routes `/api/*` directly to Spring Boot and page requests to Next.js. Development uses the same public URL layout. The proxy preserves cookies, request headers, and response status and headers, including `Set-Cookie` and `ETag`.
- Spring Boot owns session creation, validation, revocation, CSRF, and authorization. It issues the opaque, host-only `__Host-tandaan-session` cookie with `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/`. The server enforces the session lifetimes from [Private Account Access](04-private-account-access.md).
- Use `application/json` for API request and success bodies and `Cache-Control: no-store` for API responses. The JSON API returns status codes and Problem Details on errors. Next.js uses the session view to select the signed-out, setup, or tracking screen.
- The session view has `state: "signedOut"` for an anonymous browser. A signed-in view has `state: "setupRequired"` or `"ready"`, the verified `email`, and `timeZone`. The `timeZone` is `null` until setup is complete. The browser never supplies an Account ID for tracking. Spring Boot checks the session and setup gate and scopes tracking reads, writes, and replays to the signed-in Account. [Spring Boot module boundaries](05-spring-module-boundaries.md)
- Fetch a session-bound CSRF token from `GET /api/csrf` before the first write and refresh it after authentication changes. Send it as `X-CSRF-TOKEN` on all writes, including public Account forms, sign-in, and sign-out. Spring Boot rejects invalid tokens before running the use case. Refresh the token and session together before offering a retry. [Spring Security CSRF](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html)
- Clear private tracking state and pending writes across tabs on browser sign-out. Check `GET /api/session` on focus or browser Back before showing private data. Discard the previous Account’s private state and pending writes on a detected session end or Account switch. Apply a response only while it belongs to the current Account context.

### Account endpoints

| Method and path | Request body | Success |
| --- | --- | --- |
| `GET /api/session` | — | `200` with the session view, including for signed-out browsers. |
| `GET /api/csrf` | — | `200` with `{ token, session }`. Available before and after sign-in. |
| `POST /api/auth/verification/request` | `{ email }` | Neutral `202`. Used for signup and resend. |
| `POST /api/auth/verification/complete` | `{ token, password }` | `200` with a new `setupRequired` session. |
| `POST /api/auth/sign-in` | `{ email, password }` | `200` with the signed-in session view. |
| `POST /api/auth/sign-out` | — | `204`. Invalidates the current browser session. |
| `POST /api/auth/password-reset/request` | `{ email }` | Neutral `202`. |
| `POST /api/auth/password-reset/complete` | `{ token, password }` | `204`. Replaces the password and revokes the target Account’s sessions. |
| `PUT /api/account/time-zone` | `{ timeZone }` | `200` with the updated session view. Used for initial setup and later changes. |

- Verification and reset emails open Next.js forms with the token in the URL fragment. The page reads the token into memory and removes the fragment from the address bar. The form posts the token and password to Spring Boot. Opening a link leaves it usable, and logs and referrers must omit the token. [URI fragments](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment) · [Account link rules](04-private-account-access.md)
- Successful verification signs the browser into the newly created Account, replacing any current browser session. Password reset affects the target Account, requires a fresh sign-in to that Account, and leaves the browser’s session active if it belongs to a different Account.
- After an uncertain sign-in, verification, sign-out, or time-zone update, read the session view before presenting the next action. If verification or reset may have succeeded and the person is signed out, suggest trying the password they just set. Offer a fresh link if they still need access. Sending another email requires an explicit request and follows the existing rate limits.

### Timer and Time Entry endpoints

| Method and path | Request | Success |
| --- | --- | --- |
| `GET /api/timers/current` | — | `200` with `{ serverNow, runningTimer }`. `runningTimer` is `{ timerId, startedAt }` or `null`. |
| `POST /api/timers/start` | `{ actionId }` | `200` with the original `{ timerId, startedAt }`. |
| `POST /api/timers/{timerId}/stop` | Timer ID in the path | `200` with the original `{ timerId, startedAt, stoppedAt, timeEntryId }`. |
| `POST /api/time-entries` | `{ actionId, timeZone, start, end, description? }` | `200` with the original `{ timeEntryId }`. |
| `GET /api/time-entries/{entryId}` | Time Entry ID in the path | `200` with the current Time Entry and its `ETag` header. |
| `PATCH /api/time-entries/{entryId}` | `If-Match` and the changed fields from `start`, `end`, and `description`. Include `timeZone` when sending `start` or `end`. | `200` with the updated Time Entry and its new `ETag` header. |
| `DELETE /api/time-entries/{entryId}` | `If-Match` | `204`. |

- A Time Entry is `{ entryId, startAt, endAt, description, etag }`. IDs are UUID strings. Instants, including `serverNow`, are UTC date-time strings with `Z` and preserve the stored microsecond precision. `description` is a string or `null`. `etag` is the opaque strong tag, including its quotes, copied directly into `If-Match`. Its value matches the `ETag` header on individual Time Entry responses. Edits and deletes require the concrete tag for the version shown to the person. [HTTP conditional requests](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1)
- Each submitted `start` or `end` has `{ localDateTime, offset? }`. `localDateTime` uses `YYYY-MM-DDTHH:mm:ss` in the form’s `timeZone`. Spring Boot checks that the zone still matches the saved zone and resolves the endpoint against that zone’s rules. If the zone changed, keep the draft and ask the person to review the times in the new zone. A skipped time is invalid. A repeated time requires the selected offset string from the server-provided choices, such as `-04:00`. Preserve omitted fields and retain the full stored precision of omitted endpoints. Send `null` to clear the description.
- Start and manual Add use a fresh client-generated UUID `actionId` for each new submission. Spring Boot checks accepted outcomes before validating a new operation’s business input. An accepted ID returns the original outcome within its Account and operation even if a later payload differs. Stop is bound to the Timer UUID from the action and returns that Timer’s stored completion. These responses are receipts for the original operations. Read current Timer and Time Entry or history data to show the current state, including after replay or a subsequent correction. [Persistence rules](06-postgresql-persistence.md)

### Recovery after tracking writes

- Keep the pending action and any draft in the current tab’s memory. After an uncertain Start, Stop, or Add, let the person retry the same submission with the same action ID or Timer UUID. A corrected submission after a validation rejection uses a fresh action ID. After a reload, read the current state before offering another write.
- After an uncertain edit or delete, read the Time Entry first. If its values match the intended edit or it is already absent after a delete, report the current server state. If it changed differently or disappeared during an edit, explain what changed and preserve the draft. Retrying against a newer version requires confirmation and that version’s `ETag`. If the read returns the original version, the person can retry with that tag.
- Preserve drafts on validation or conflict errors. Refresh Timer state on open, tab focus, and after Timer actions. Refresh affected history after successful tracking writes. A retryable clock error identifies a write that made no change. An interrupted response leaves the outcome uncertain until replay or reconciliation.

### History endpoint

`GET /api/history` returns `200` with `{ timeZone, from, through, days, next }`. `from` and `through` are inclusive `YYYY-MM-DD` date labels. A request without `through` starts with today in the saved zone. A supplied `through` gives the end date for an older page or a direct date lookup.

- Return seven contiguous Calendar Days in descending date order, including dates with zero recorded time. Each day is `{ date, totalMicros, portions }`. Each portion is `{ startAt, endAt, durationMicros, timeEntry }`, with UTC instants clipped to that Calendar Day and the whole Time Entry carrying the `etag` for editing or deleting it. Sort portions by descending start instant and use the Time Entry ID to break ties.
- `totalMicros` and `durationMicros` are integer elapsed microseconds. Derive portions and Daily Totals from one consistent view using the zone resolved for the request. Include separate portions when the same local date recurs. Round down to whole seconds only for display, after summing each Daily Total. [Calendar Days and Daily Totals](03-calendar-days-and-totals.md) · [History persistence rules](06-postgresql-persistence.md#history-and-daily-totals)
- `next` is `{ through, timeZone }` when there is earlier recorded history, with `through` set to the date before `from`. Otherwise it is `null`. Pass both values as query parameters to continue. If the saved zone has changed, return `409` and the current zone. Restart pagination with the current zone. Each page reflects its own consistent read.

### Errors

Spring Boot returns RFC 9457 `application/problem+json` with a stable `type` URI, `title`, HTTP `status`, and a human-readable `detail` when useful. The table gives the type suffixes under `/api/problems/`. Clients use the type and status for behavior. Field validation adds `errors`, an array with a JSON Pointer `pointer`, a stable `code`, and a `detail` for each invalid field. Never include credential values, tokens, or records from another Account. [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html)

| Status | Problem type suffix | Contract |
| --- | --- | --- |
| `400` | `malformed-request` | The request cannot be parsed or a path, query, or header value has invalid syntax. |
| `401` | `authentication-required`, `invalid-credentials` | An authenticated endpoint needs a valid session, or sign-in failed. Use the same credential failure response across email addresses. |
| `403` | `setup-required`, `csrf-rejected` | Complete time-zone setup or refresh the session and CSRF token, respectively. |
| `404` | `not-found` | A Timer or Time Entry is missing or belongs to another Account. Use the same response in either case. |
| `409` | `time-entry-overlap`, `running-timer-conflict` | Include `timeEntry: { entryId, startAt, endAt }` or `runningTimer: { timerId, startedAt }` from the signed-in Account. |
| `409` | `time-zone-changed`, `account-already-exists` | For a stale form or history continuation, include `currentTimeZone`. For verified signup when another completion already created the Account, direct the person to sign-in or recovery. |
| `412` | `stale-time-entry` | The Time Entry exists and the supplied `If-Match` tag no longer matches. Read the current version before confirming another write. |
| `422` | `validation-failed` | Return field errors for invalid input, such as an end before or equal to the start, a future end, an invalid password, or a skipped local time. A repeated local time returns `offsetChoices` for that field in chronological occurrence order. |
| `422` | `invalid-link` | The verification or reset link is expired or unusable. Offer a fresh link. |
| `428` | `precondition-required` | Edit or delete is missing the required concrete `If-Match` tag. [HTTP 428](https://www.rfc-editor.org/rfc/rfc6585.html#section-3) |
| `429` | `rate-limited` | Report public throttling only where the response preserves Account privacy. Keep per-address email request responses neutral. |
| `503` | `retryable-clock` | The server clock prevented a Timer write. The Timer, Time Entries, and accepted outcomes are intact. |

Use these endpoints, shapes, and failure cases for [Next.js Component and State Boundaries](09-nextjs-component-and-state.md) and the web-to-API checks in [Local Development and Verification](10-development-and-verification.md).
