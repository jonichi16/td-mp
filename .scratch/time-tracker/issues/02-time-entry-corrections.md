# Define Manual Time Entries and Corrections

Type: grilling
Labels: wayfinder:grilling
Status: resolved
Blocked by: 01

## Question

What can people create, change, or delete when correcting their own Time Entries? Decide which details are editable, how to handle overlapping intervals and invalid times, and what happens when a correction conflicts with a running Timer.

Use the running Timer rules from [Define Timer Behavior](01-timer-behavior.md).

## Answer

- People can add missed time with a start, an end, and an optional description. They can change those same fields on any of their own completed Time Entries, whether added manually or saved by Stop.
- Manual adds and edits require a start strictly before the end. The end must be at or before the current server time when the correction is accepted. Overnight and older intervals are allowed without a separate lookback or duration limit. Local time interpretation follows [Define Calendar Days and Daily Totals](03-calendar-days-and-totals.md).
- A new or changed interval must avoid overlapping any other completed Time Entry in the same account. An entry may start exactly when another ends.
- While a Timer is running, a new or changed interval must end at or before the Timer’s start. The Timer keeps running, and people can still edit descriptions and delete completed entries. The server checks for overlaps and the running Timer against the current account state when accepting a correction, including when actions arrive concurrently.
- People can permanently delete any of their own completed Time Entries after confirming. A successful add, edit, or delete updates history and the affected daily totals. A repeated Stop still returns its original outcome and leaves any subsequent correction in place.
- Edits and deletes apply to the version of the Time Entry the person saw. If the entry changed or was deleted in the meantime, the app rejects the stale action, explains what happened, and preserves any unsaved edit.
- If an add or edit fails validation, the app keeps the draft and identifies the field that needs fixing, the conflicting completed Time Entry, or the running Timer, as applicable.
