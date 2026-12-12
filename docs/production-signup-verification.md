# Verify production signup and recovery

Keep the production origin restricted to authorized testers while running these checks. Use the release build, intended HTTPS proxy, production settings, and inboxes you control. `pnpm verify` exercises signup and recovery with Mailpit. The launch check requires delivery through the selected production relay.

## Configure the deployment

1. Use Resend as the initial production SMTP relay. Add the sending domain in Resend, publish its required DNS records, and wait for verification. Set `TANDAAN_MAIL_FROM` to `no-reply@<verified-sending-domain>` with the actual verified domain. Keep click tracking disabled so the relay delivers the original account links. [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction) · [Resend click tracking](https://resend.com/blog/open-and-click-tracking)
2. Set `TANDAAN_PUBLIC_ORIGIN` to the canonical HTTPS origin, such as `https://tandaan.example.com`. Route pages and `/api/*` through that origin. Restrict backend access to the proxy, which must supply the actual client IP and replace or remove forwarding headers supplied by untrusted clients. Spring uses the forwarded client IP when applying IP limits. [Caddy reverse proxy documentation](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
3. Keep the local Spring profile off. Set `SPRING_MAIL_HOST=smtp.resend.com`, `SPRING_MAIL_PORT=587`, and `SPRING_MAIL_USERNAME=resend`. Store a Resend API key with sending access in the deployment’s secret store and inject it as `SPRING_MAIL_PASSWORD`. Leave SMTP debug logging off to keep credentials and link tokens out of logs. [Resend SMTP configuration](https://resend.com/docs/send-with-smtp) · [Spring Boot mail properties](https://docs.spring.io/spring-boot/appendix/application-properties/)

Use these entries in the deployment’s Spring properties file to require authenticated SMTP and STARTTLS with certificate and hostname validation. [Angus Mail SMTP properties](https://eclipse-ee4j.github.io/angus-mail/docs/api/org.eclipse.angus.mail/org/eclipse/angus/mail/smtp/package-summary.html)

```properties
spring.mail.properties[mail.smtp.auth]=true
spring.mail.properties[mail.smtp.starttls.enable]=true
spring.mail.properties[mail.smtp.starttls.required]=true
spring.mail.properties[mail.smtp.ssl.checkserveridentity]=true
```

Set the production limits explicitly and record the effective values. The IP and sign-in values below are proposed starting values from the repository defaults. Keep the shared per-address allowance at one link email per 60 seconds and five per rolling hour.

| Limit | Maximum or cooldown | Window |
| --- | --- | --- |
| Verification, resend, and reset per email address | `TANDAAN_EMAIL_ADDRESS_MAX_REQUESTS=5` and `TANDAAN_EMAIL_ADDRESS_COOLDOWN=60s` | `TANDAAN_EMAIL_ADDRESS_WINDOW=1h` |
| Verification and resend requests per IP | `TANDAAN_SIGNUP_IP_MAX_REQUESTS=30` | `TANDAAN_SIGNUP_IP_WINDOW=1h` |
| Reset requests per IP | `TANDAAN_PASSWORD_RESET_IP_MAX_REQUESTS=30` | `TANDAAN_PASSWORD_RESET_IP_WINDOW=1h` |
| Sign-in attempts per IP | `TANDAAN_SIGN_IN_IP_MAX_REQUESTS=60` | `TANDAAN_SIGN_IN_IP_WINDOW=15m` |
| Failed sign-ins per email address | `TANDAAN_SIGN_IN_MAX_FAILURES=5` | `TANDAAN_SIGN_IN_FAILURE_WINDOW=15m` |

## Verify through the production origin

Use separate test Accounts and client IPs, or wait for the relevant limit windows to clear between checks. For delivery checks, confirm receipt in the inbox and match it to the relay’s delivery event. A link request can return `202` before delivery, when delivery is suppressed, or when it later fails.

| Check | Procedure and expected result |
| --- | --- |
| Signup delivery and redemption | Request verification for an unused address. Check the verified `From` address and the canonical HTTPS origin of the `/verify-email` link. Use the link to set a password and confirm that the browser is signed in and asked to set a time zone. Submitting the same link again yields an unusable-link response. |
| Recovery delivery and redemption | Keep the Account signed in on a second browser and request a reset from a signed-out browser. Confirm the email reaches the saved verified inbox from the same sender and links to `/reset-password` at the canonical origin. Redeem it and confirm receipt of the reset confirmation, revocation of the existing session, and successful sign-in with the new password. The old password and redeemed link both fail. |
| Reissue after expiry | Use a fresh unused address for verification and a separate verified Account for reset. Request both emails and leave the links unredeemed. After 24 hours for verification and 30 minutes for reset, submit each expired link and confirm `422` with `/api/problems/invalid-link`. Request fresh links, confirm delivery, and redeem each successfully. |
| Neutral responses | For each request endpoint, compare registered and unused addresses. Expect the same `202` status, empty body, and public message below the IP limit. For sign-in, compare an incorrect password on a registered Account and the same password on an unused address. Expect matching `401` responses. Collect elapsed times over repeated, interleaved samples from the same client and record sample counts, medians and spread. Investigate a consistent timing difference by registration status. Check inboxes for eligibility separately. |
| Shared address allowance | Request verification for a fresh address, redeem it promptly, then request reset for the same address within 60 seconds of the verification request. Expect neutral `202` and no reset email. At or after 60 seconds, expect a reset email. Request three more reset emails at least 60 seconds apart. These four and the original verification email fill the hourly allowance. After one more cooldown, request a sixth link within the same hour. Expect `202` and no email. Once the first request is outside the rolling hour, a new request should deliver. Count link emails and use alternate casing in one request to check that it shares the allowance. |
| IP limits | Test verification/resend, reset, and sign-in separately at their configured maxima. Submit validly formed requests from one client IP using a registered test address for verification and an unused address for reset so the check sends no link emails. Use incorrect credentials for sign-in. After reaching the maximum, the next request should return `429` with `/api/problems/rate-limited`. Confirm another IP is still within its own allowance and the first IP can request again when its window clears. |
| Failed sign-in limit | From an IP below its limit, submit the configured number of wrong passwords for a fresh test Account, varying the email casing. Try its correct password during the window. Expect the same `401` as an ordinary incorrect sign-in. Wait for the failure window to clear and confirm the correct password works. |

## Record the launch evidence

Capture the release revision, test dates in UTC, tester, origin, relay and sender, effective limits, and one result per check. Include relevant status and problem types, request or relay event IDs, and neutral-response timing summaries. Keep passwords, SMTP secrets, session cookies, and complete verification or reset links out of the record. Open signup only after the production checks pass.
