# 23: Verify production signup and recovery configuration

**What to build:** Verify that signup and recovery work with the intended production sender and limits before public signup opens.

**Blocked by:** 16 — Recover access through a verified inbox

**Status:** needs-info

- [ ] Select the production SMTP relay and verify the sender. Use the deployable settings for the relay and sender to deliver both verification and recovery mail.
- [ ] Set production IP and failed sign-in limits. Verify the shared default of one verification or reset email per address per 60 seconds and five per hour across both flows.
- [ ] In the production configuration, verify delivery, successful link redemption, reissue after expiry, comparable neutral public responses, and effective throttling. Record the results before opening public signup.

**Source decisions:** [Decision 04](04-private-account-access.md) · [Decision 11](11-production-signup-configuration.md)

## Comments

Prepared `docs/production-signup-verification.md` on `integration/production-signup-verification` at `c54e520`. The guide selects Resend as the initial SMTP relay, documents its Spring settings, and proposes the repository defaults for the production IP and failed sign-in limits.

The local Maven run passed 42 PostgreSQL and Mailpit integration tests and one Spring Modulith test. A focused run using the application's default email limits confirmed suppression at 59 seconds, delivery at 60 seconds, a combined cap of five verification and reset link emails per rolling hour, and delivery after the first request aged out.

Production hosting and HTTPS origin, the sending domain, and controlled test inboxes are still undecided. Sender verification, deployment of the rate limits, and the production checks remain pending. Record the live results here before opening public signup.
