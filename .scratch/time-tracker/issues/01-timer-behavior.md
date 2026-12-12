# Define Timer Behavior

Type: grilling
Labels: wayfinder:grilling
Status: resolved

## Question

What should happen when someone starts or stops a Timer, refreshes the page, closes the browser, or takes the same action in another tab or device?

Decide whether a person can have more than one running Timer, whether pause and resume are part of the first release, how repeated actions should behave, and when a running Timer becomes a completed Time Entry.

## Answer

- Each account can have at most one running Timer. The same Timer is available across the account's tabs and devices.
- The first release offers Start and Stop. Pause, Resume, and Discard are deferred.
- A Timer keeps running through page refresh, browser closure, and sign-out until someone explicitly stops it. When the person returns to their account, they see the same Timer and its elapsed time.
- A successful Stop ends the Timer and immediately saves exactly one Time Entry to history. Both changes succeed or fail together, and Stop requires no separate Save action.
- Start and Stop require a connection and use the server's time when it accepts each action. A running Timer continues through connection loss. Offline actions are unavailable in the first release.
- When Starts arrive concurrently, the first successful Start sets the Timer's start time. Any fresh Start received while a Timer is running returns that Timer with its original start time.
- Stop applies to the Timer the person saw when they pressed it. Repeating Stop returns that Timer's original completion outcome. If a newer Timer is running, it keeps running.
- Retrying the same accepted Start recovers its original outcome even after that Timer has stopped. Starting another Timer requires a fresh Start action.
- The app refreshes Timer state on open, when a tab regains focus, and after a Timer action. Changes from other devices appear at the next refresh. Live updates to already-open tabs are deferred.
