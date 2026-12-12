# Define Signup and Private Account Access

Type: grilling
Labels: wayfinder:grilling
Status: resolved

## Question

How should a person register through public self-service signup, verify their account, sign in, recover access, and sign out? Decide who owns identity and sessions, when an account can start tracking, what protections signup needs at launch, and how access to another account’s Timer or Time Entries is prevented.

## Answer

### Ownership and signup

- Tandaan owns authentication and manages its own users. Spring Boot uses Spring Security for sign-in, session validation, and access control. PostgreSQL stores Accounts, credentials, and server-side sessions. A stable internal ID identifies each Account, which owns its Timer and Time Entries.
- Public signup starts with an email address. Tandaan sends a verification link. The link opens a form where the person chooses a password. Submitting a valid link and password creates the verified Account and signs the person in.
- There is one Account per email address. Compare addresses case-insensitively across signup, sign-in, and recovery. Preserve the verified address for delivery, and keep dots and `+` tags significant. If multiple attempts complete for the same address, the first creates the Account. Later attempts leave it intact and direct the person to sign-in or recovery.
- Before tracking unlocks, the signed-in person must confirm or choose their saved time zone. Suggest the browser’s zone when available. Sign-in resumes unfinished setup. Spring Boot blocks access to the Timer, Time Entries, history, and Daily Totals until setup is complete. [Define Calendar Days and Daily Totals](03-calendar-days-and-totals.md)
- Sign-in uses email and password. Signup and reset accept 15–128 characters, support passphrases and password managers, and allow paste and autofill. Check proposed passwords against a local blocklist of common and compromised passwords. Store passwords as salted Argon2id hashes.

### Recovery and sessions

- Send a password reset link only to the Account’s saved, verified email address. Recovery requires access to that inbox. Requesting a reset leaves the password and sessions active. Completing it replaces the password, invalidates all existing sessions, triggers a confirmation email, and requires a new sign-in. The password update and session revocation take effect together, including when sign-in and reset overlap.
- Verification links expire after 24 hours. Reset links expire after 30 minutes. Use random, single-use tokens bound to their address and purpose, store their digests for validation, and keep link secrets out of logs and referrers. Opening either link displays a form. A successful submission consumes the link and invalidates all outstanding links for that address and purpose. People can request a fresh link after expiry. Resending leaves earlier links usable until expiry or successful completion.
- Spring Boot issues an opaque `Secure`, `HttpOnly` session cookie and requires CSRF protection on state-changing requests. A session expires after 24 hours of inactivity or seven days total, whichever comes first. Ordinary sign-out invalidates the current browser session across its tabs. Other devices stay signed in. The Account’s Timer keeps running through sign-out, expiry, and password reset. [Define Timer Behavior](01-timer-behavior.md)
- On sign-out, clear private tracking data from open tabs in that browser and show the signed-out view. Check the session on tab focus or browser Back before showing private data. On another device, require sign-in when its next session check detects expiry or revocation.

### Account isolation

- For every tracking read and write, Spring Boot resolves the Account from the authenticated server-side session and scopes access to its internal ID. Apply that rule to the Timer, Time Entries, history, Daily Totals, and retry outcomes. A Time Entry belonging to another Account yields the same result as a missing entry.

### Launch protections and email delivery

- Apply configurable, temporary per-address and per-IP limits to signup, sign-in, verification resend, and reset. Start with one verification or reset email per address per 60 seconds and at most five per hour across those flows. Set separate limits for failed sign-ins and IP traffic. Keep public responses neutral and timing comparable across registered and unregistered addresses. Introduce CAPTCHA if abuse warrants it.
- Tandaan generates and validates its account links. An SMTP relay handles delivery from a verified production sender. Before opening public signup, verify rate limiting, neutral responses, email delivery, link redemption, and the ability to request a fresh link after expiry in the production configuration.
