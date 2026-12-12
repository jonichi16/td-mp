# Validate the Timer and History Workflow

Type: prototype
Labels: wayfinder:prototype
Status: resolved
Blocked by: 02, 03

## Question

Can someone quickly start and stop a Timer, tell whether it is still running, correct a missed or inaccurate Time Entry, and find the day’s total? Use a small interactive prototype to evaluate the workflow on narrow and wide screens, with keyboard navigation and feedback for loading, empty, and failed actions.

Use the workflows from [Define Timer Behavior](01-timer-behavior.md), [Define Manual Time Entries and Corrections](02-time-entry-corrections.md), and [Define Calendar Days and Daily Totals](03-calendar-days-and-totals.md).

## Answer

Use the **Split** layout as the implementation baseline. On wide screens, the Timer sits beside History. On narrow screens, the Timer comes first and History follows in the same view. Keep the running or stopped label beside the elapsed time and surface the selected date’s Daily Total above its Time Entries. The **Journal** variant also keeps the flow on one page, with a compact Timer above a timeline. **Focus** gives the Timer more space and adds a view change to reach History.

- **Start and Stop.** Keep one primary Timer action in a stable position. Stop saves the Time Entry immediately and confirms the save. History returns to today so the new entry and updated total are visible. When Stop fails, keep the elapsed time running and offer the same action again.
- **Corrections.** Put **Add missed time** in the History header and **Edit** and **Delete** on each row. Open the whole Time Entry from either day of an overnight entry. Confirm deletion, preserve drafts on failures and stale edits, and focus the field that needs correction or the occurrence picker when local time repeats.
- **History.** Provide a date picker and adjacent-day controls, show a zero total on a loaded empty day, and show loading and retry feedback when History is unavailable. Show each overnight portion on its own Calendar Day. Keep the running Timer separate from completed totals.
- **Keyboard.** Open forms with focus inside the dialog, restore focus after closing, and move focus to the History heading when retrying a failed load.

Chrome walkthroughs at 390 px and 1280 px covered all three layouts, keyboard controls and focus, Timer start and stop, failed actions and retry, add/edit/delete, empty history, overnight totals, and skipped and repeated local times. These were browser checks. The layout recommendation remains a usability hypothesis pending participant feedback. The demo uses in-memory state and resets on reload.

## Prototype

Local tag `archive/prototype-timer-and-history`, commit `1cefd58`. In a checkout of that tag, run `pnpm --filter @tandaan/web dev` and open [the prototype](http://localhost:3000/prototype/timer-history?variant=A). Switch with the floating controls or left and right arrow keys. The URL accepts `A` (Split), `B` (Journal), and `C` (Focus). Expand **Prototype controls** to simulate a failed write, failed history refresh, or stale correction, or to change the example Account’s time zone.

Use these decisions in [Define Next.js Component and State Boundaries](09-nextjs-component-and-state.md).
