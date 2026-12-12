# Define Next.js Component and State Boundaries

Type: grilling
Labels: wayfinder:grilling
Status: resolved
Blocked by: 07, 08

## Question

Which parts of the approved workflow should render on the server or run in the browser? Decide where Axios and Zod are used, how server data is refreshed after mutations, what interactive state belongs in Zustand, and how next-themes, shadcn/ui, lucide-react, and Tailwind CSS fit the component structure.

Use the outcomes of [Define the Web and API Contract](07-web-api-contract.md) and [Validate the Timer and History Workflow](08-timer-and-history-prototype.md).

The prototype source is at the local tag `archive/prototype-timer-and-history` (`1cefd58`). Use issue 08’s Split layout and workflow decisions as the starting point for component and state design.

## Answer

### Server and browser components

- Keep App Router layouts, the app shell, and static public content in Server Components. Put session checks, account forms, and tracking interactions in Client Components. Start with a neutral shell and use `GET /api/session` to choose the signed-out, time-zone setup, or tracking screen. Load private Timer and History data after the session reports `ready`. Keep private data out of server-rendered payloads and browser persistence. [Next.js Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
- Use the Split layout from [the prototype](08-timer-and-history-prototype.md). Compose a Timer panel, a History panel with the date controls and Daily Total above the Time Entries, and dialogs for adding, editing, and confirming deletion. The Timer comes first on narrow screens and sits beside History on wide screens. Preserve the prototype’s stable Timer action, keyboard focus behavior, and draft recovery.

### API client and state

- Use one browser Axios instance for relative `/api` requests. Typed endpoint functions handle headers such as `X-CSRF-TOKEN` and `If-Match` and parse JSON success bodies and Problem Details with Zod. Handle bodyless successes separately. Use Zod for immediate form feedback on required values and input shape. Spring Boot decides business validity, including overlap, skipped or repeated local times, and Time Entry versions. Keep UTC instants and ETags intact for correction flows. [API contract](07-web-api-contract.md) · [Axios error handling](https://axios.rest/pages/advanced/error-handling) · [Zod basics](https://zod.dev/basics)
- Give each mounted tracking screen its own in-memory Zustand store for the selected Calendar Day and pending or uncertain submissions shared across Timer and History. Keep draft fields, dialog focus, and the elapsed display tick local. Client data hooks own current API snapshots and their loading and error states. Keep the session view and CSRF token in browser memory at the session boundary. [Zustand’s Next.js guide](https://zustand.docs.pmnd.rs/learn/guides/nextjs)
- Open History on today in the Account’s saved time zone. Use the date picker and adjacent-day controls with the API’s seven-day responses. Keep the selected date in tab memory for this release. Render the returned portions and Daily Totals, dropping fractional seconds for display. Compute the running Timer’s elapsed baseline from `serverNow` and `startedAt`, and advance the display with `performance.now()` between reads. [Calendar Day rules](03-calendar-days-and-totals.md) · [MDN on `performance.now()`](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now)

### Refresh and recovery

- Refresh the current Timer when tracking opens, on tab focus after checking the session, and after Timer actions. After a confirmed Stop, select today and reload History. After a confirmed Add, Edit, or Delete, reload the selected day and discard older History pages held in memory. When the time zone changes, reload History in the new zone and restart pagination. Preserve any affected form draft for review in the new zone.
- Track write and refresh outcomes independently. If a confirmed save is followed by a failed read, show the save confirmation and offer **Retry refresh**. Follow issue 07’s replay rules for uncertain Timer and Add submissions and its read-before-retry rules for uncertain edits and deletes. Preserve validation and conflict drafts. A rejected CSRF token triggers a session and CSRF refresh before offering a retry. [API recovery rules](07-web-api-contract.md#recovery-after-tracking-writes)
- Hide private content while checking the session on focus or Back, including when restoring a page from the browser’s back/forward cache. On a transient check failure, keep drafts in tab memory and offer a session-check retry. On confirmed sign-out or Account switch, clear or reset private snapshots, drafts, pending submissions, and CSRF state. Send a cross-tab session-change signal with no private payload. Apply responses only while they belong to the current Account context, and discard older History responses when the selected request changes. [MDN on page restoration](https://developer.mozilla.org/en-US/docs/Web/API/Window/pageshow_event) · [MDN on cross-tab messaging](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API)

### UI primitives and theme

- Use shadcn/ui for shared controls and dialogs, Tailwind CSS for the responsive layout and theme tokens, and lucide-react for icons. Give icon-only controls accessible names. Carry forward the prototype’s loading, empty, and retry feedback, including focus restoration after closing dialogs and moving focus to the History heading when retrying its load.
- Mount a small client `next-themes` provider inside the server root layout. Default to the system theme, with light and dark overrides saved as browser-local preferences. Wait for the client to mount before rendering the current theme choice. [shadcn/ui Next.js dark mode guide](https://ui.shadcn.com/docs/dark-mode/next)

Use these boundaries in [Define Local Development and Verification](10-development-and-verification.md).
