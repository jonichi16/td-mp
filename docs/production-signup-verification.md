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
| Neutral responses | Compare a registered and an unused address separately for `POST /api/auth/verification/request`, `POST /api/auth/password-reset/request`, and `POST /api/auth/sign-in`. Expect the same `202` status, empty body, and public message for each email request pair. Use the same wrong password for each sign-in pair and expect matching `401` responses. Interleave repeated samples from the same client within each path. Use a fresh pair for each sample, or wait for the relevant address windows to clear. For email, start with the shared cooldown and hourly allowance clear, including any verification email used to set up the Account. For sign-in, keep both addresses below the failure cap. Keep each batch below its IP limit and wait for the IP window to clear before continuing. Record sample counts, medians, and spread per path. Investigate consistent timing differences by registration status and check inboxes separately for eligibility. |
| Shared address allowance | Request verification for a fresh address, redeem it promptly, then request reset for the same address within 60 seconds of the verification request. Expect neutral `202` and no reset email. At or after 60 seconds, expect a reset email. Request three more reset emails at least 60 seconds apart. These four and the original verification email fill the hourly allowance. After one more cooldown, request a sixth link within the same hour. Expect `202` and no email. Once the first request is outside the rolling hour, a new request should deliver. Count link emails and use alternate casing in one request to check that it shares the allowance. |
| IP limits | Review the deployed network and proxy settings. Confirm the backend is reachable only through the proxy, which forwards the actual client IP and strips or replaces untrusted forwarding headers. Test verification/resend, reset, and sign-in separately. Start from a client IP with a clear window and let N be that path’s configured IP maximum. Within one window, verify that each of the first N requests returns the ordinary response (`202` for verification/resend and reset, `401` for wrong credentials) and request N+1 returns `429` with `/api/problems/rate-limited`. Use a registered address for verification/resend and an unused address for reset to avoid sending link emails. Repeat the request from a second IP with a clear window while the first is still limited. Confirm the same ordinary response from the second IP and from the first IP after its window clears. |
| Failed sign-in limit | Use two disposable verified Accounts with clear failure windows and client IPs below their sign-in limit. Let N be the configured address failure maximum. Expect `401` with `/api/problems/invalid-credentials` for each wrong attempt. For the first Account, make N−1 wrong attempts and confirm the correct password still signs in (`200`) within one failure window. For the second Account, make N wrong attempts, varying the email casing, and confirm the correct password returns the same `401` within one failure window. After the second Account’s failure window clears, confirm the correct password signs in (`200`). |

## Record the launch evidence

Capture the release revision, test dates in UTC, tester, origin, relay and sender, effective limits, and one result per check. Include the deployed proxy and backend access review, relevant status and problem types, request or relay event IDs, and neutral-response timing summaries. Keep passwords, SMTP secrets, session cookies, and complete verification or reset links out of the record. Open signup only after the production checks pass.
