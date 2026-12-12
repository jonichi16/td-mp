# Define Calendar Days and Daily Totals

Type: grilling
Labels: wayfinder:grilling
Status: resolved

## Question

Which time zone defines a person’s day, and how should the history and daily totals represent a Time Entry that spans midnight? Decide how to interpret a change of time zone, handle daylight-saving transitions, and display duration precision.

## Answer

- Each account saves one named time zone, such as `Asia/Manila`. During account setup, Tandaan suggests the browser’s time zone when available. The person confirms it or picks a zone. The saved zone defines Calendar Days, history, and how Tandaan interprets manual date and time inputs on every device.
- People can change the saved time zone in settings. Tandaan regroups all history and recalculates Daily Totals in the new zone using the original start and end instants of every Time Entry.
- History shows a Time Entry on each Calendar Day it contributes to, displaying the portion and duration for that local date. An entry from 11 p.m. to 1 a.m. on an ordinary night appears on both dates and contributes one hour to each. Editing or deleting it from either date applies to the whole Time Entry.
- Durations measure elapsed time between the actual start and end. If the clock jumps from 2 a.m. to 3 a.m., an entry from 1:30 a.m. to 3:30 a.m. lasts one hour.
- If a manually entered start or end time falls in a period the clock skipped, identify that field as invalid and keep the draft. If the time occurs twice, ask the person to choose the first or second occurrence and show the UTC offset of each.
- Accept manual start and end times to the second. Preserve the exact timestamp of any endpoint the person leaves as it was, including both endpoints on a description-only edit.
- Daily Totals include completed Time Entries. The running Timer shows its elapsed time separately. A successful Stop saves the Time Entry and updates each affected Daily Total.
- Display entry durations and Daily Totals in hours, minutes, and seconds. Sum durations at full precision, then drop fractional seconds when displaying each value.
