# Define Production Signup Configuration

Type: grilling
Labels: wayfinder:grilling
Status: resolved
Blocked by: 04, 10

## Question

Which settings does the implementation need for production verification and password reset email, and which choices must be made before public signup opens? Decide when to select the SMTP relay and verified sender, and which email, IP, and failed sign-in limits the specification should fix or leave configurable.

Use the launch protections in [Define Signup and Private Account Access](04-private-account-access.md) and the verification plan in [Define Local Development and Verification](10-development-and-verification.md).

## Answer

- Make the SMTP relay and sender address configurable. Choose the production relay, verify the sender, and test verification and password reset email through that setup before opening public signup.
- Keep the shared per-address defaults for verification and password reset email at one email per 60 seconds and five per hour across both flows. Keep IP traffic and failed sign-in limits separately configurable. Set those limits for the production deployment and verify that they work before opening public signup.
