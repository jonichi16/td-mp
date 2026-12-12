package app.tandaan;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import app.tandaan.tracking.internal.AccountAccessTestController;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
@Import(AccountAccessTestController.class)
class SessionIT {
    private static final PostgreSQLContainer postgres = PostgresTestDatabase.container();

    @Container
    static final GenericContainer<?> mailpit = new GenericContainer<>("axllent/mailpit:v1.34.1")
        .withExposedPorts(1025, 8025)
        .waitingFor(Wait.forHttp("/readyz").forPort(8025));

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TestClock CLOCK = new TestClock();

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", postgres::getJdbcUrl);
        properties.add("spring.datasource.username", postgres::getUsername);
        properties.add("spring.datasource.password", postgres::getPassword);
        properties.add("spring.mail.host", mailpit::getHost);
        properties.add("spring.mail.port", () -> mailpit.getMappedPort(1025));
        properties.add("tandaan.public-origin", () -> "https://localhost:8443");
        properties.add("tandaan.accounts.email-address-cooldown", () -> "45s");
        properties.add("tandaan.accounts.email-address-window", () -> "45m");
        properties.add("tandaan.accounts.email-address-max-requests", () -> 4);
        properties.add("tandaan.accounts.email-ip-max-requests", () -> 10);
        properties.add("tandaan.accounts.email-ip-window", () -> "45m");
        properties.add("tandaan.accounts.password-reset-ip-max-requests", () -> 7);
        properties.add("tandaan.accounts.password-reset-ip-window", () -> "45m");
        properties.add("tandaan.accounts.sign-in-ip-max-requests", () -> 8);
        properties.add("tandaan.accounts.sign-in-ip-window", () -> "2m");
        properties.add("tandaan.accounts.sign-in-max-failures", () -> 2);
        properties.add("tandaan.accounts.sign-in-failure-window", () -> "5m");
    }

    @LocalServerPort
    int port;

    @BeforeEach
    void advanceClockBetweenTests() {
        CLOCK.advance(Duration.ofDays(8));
    }

    @Test
    void signsBackIntoAnAccountWithTheVerifiedEmailCasingAndResumesSetup() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "Resume.Setup+Test@example.com";
            var existing = signUp(client, email);
            var anonymous = csrf(client, null);
            var response = signIn(client, anonymous, email.toLowerCase(Locale.ROOT),
                "This paper plane has a blue wing");
            assertSetup(response, email);

            String cookie = sessionCookie(response);
            assertThat(cookie).isNotEqualTo(anonymous.cookie()).isNotEqualTo(existing.cookie());
            assertSignedOut(client, anonymous.cookie());
            assertSetup(readSession(client, cookie), email);
            assertProblem(signIn(client, new Browser(cookie, anonymous.csrf()), email,
                "This paper plane has a blue wing"), 403, "csrf-rejected");
        }
    }

    @Test
    void sendsResetLinksOnlyToTheSavedVerifiedAddressWithANeutralResponse() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "Reset.Inbox+Test@example.com";
            var session = signUp(client, email);
            CLOCK.advance(Duration.ofMinutes(1));

            String unknown = "Reset.Inbox@example.com";
            var absent = requestReset(client, session, unknown);
            var verified = requestReset(client, session, email.toLowerCase(Locale.ROOT));
            assertSameNeutralResponse(absent, verified);
            waitForLink(client, email, 2, "/reset-password#");
            assertThat(messages(client, unknown)).isEmpty();
            assertSetup(readSession(client, session.cookie()), email);
        }
    }

    @Test
    void replacesCredentialsAndRevokesEveryTargetSessionWhilePreservingAnotherAccount() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "recover-password@example.com";
            String oldPassword = "This paper plane has a blue wing";
            String newPassword = "A new passphrase for the hillside";
            var target = signUp(client, email);
            var separate = signIn(client, csrf(client, null), email, oldPassword);
            assertSetup(separate, email);
            var other = signUp(client, "other-recovery-browser@example.com");
            CLOCK.advance(Duration.ofMinutes(1));
            assertThat(requestReset(client, target, email).statusCode()).isEqualTo(202);
            String token = token(waitForLink(client, email, 2, "/reset-password#"));
            CLOCK.advance(Duration.ofMinutes(1));
            assertThat(requestReset(client, other, email).statusCode()).isEqualTo(202);
            String outstanding = token(waitForLink(client, email, 3, "/reset-password#"));

            assertProblem(redeemReset(client, other, token, "short"), 422, "validation-failed");
            assertSetup(readSession(client, target.cookie()), email);
            var completed = redeemReset(client, other, token, newPassword);
            assertThat(completed.statusCode()).isEqualTo(204);
            assertThat(completed.body()).isEmpty();
            assertThat(completed.headers().firstValue("Cache-Control")).contains("no-store");
            assertThat(completed.headers().firstValue("Set-Cookie")).isEmpty();
            assertSignedOut(client, target.cookie());
            assertSignedOut(client, sessionCookie(separate));
            assertSetup(readSession(client, other.cookie()), "other-recovery-browser@example.com");
            assertProblem(redeemReset(client, other, token, newPassword), 422, "invalid-link");
            assertProblem(redeemReset(client, other, outstanding, newPassword), 422, "invalid-link");

            var anonymous = csrf(client, null);
            assertProblem(signIn(client, anonymous, email, oldPassword), 401, "invalid-credentials");
            assertSetup(signIn(client, anonymous, email, newPassword), email);
            await().atMost(Duration.ofSeconds(8)).untilAsserted(() ->
                assertThat(messages(client, email)).hasSize(4).anySatisfy(message ->
                    assertThat(message.path("Subject").asString()).isEqualTo("Your Tandaan password was reset")));
        }
    }

    @Test
    void ineligibleRequestsLeaveTheAddressAllowanceAvailableForLinkDelivery() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "email-allowance-delivery@example.com";
            var anonymous = csrf(client, null);
            assertThat(requestReset(client, anonymous, email).statusCode()).isEqualTo(202);
            assertThat(requestEmail(client, anonymous, email).statusCode()).isEqualTo(202);
            String verification = token(waitForLink(client, email, 1));
            assertSetup(complete(client, anonymous, verification, "This paper plane has a blue wing"), email);

            CLOCK.advance(Duration.ofMinutes(1));
            var browser = csrf(client, null);
            assertThat(requestEmail(client, browser, email).statusCode()).isEqualTo(202);
            assertThat(requestReset(client, browser, email).statusCode()).isEqualTo(202);
            waitForLink(client, email, 2, "/reset-password#");
        }
    }

    @Test
    void sharesTheAddressAllowanceWithVerificationAndLimitsResetIpTrafficSeparately() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "shared-email-budget@example.com";
            var browser = signUp(client, email);
            var cooldown = requestReset(client, browser, email.toUpperCase(Locale.ROOT));
            assertThat(cooldown.statusCode()).isEqualTo(202);
            CLOCK.advance(Duration.ofSeconds(44));
            assertSameNeutralResponse(cooldown, requestReset(client, browser, email));
            CLOCK.advance(Duration.ofSeconds(1));
            assertSameNeutralResponse(cooldown, requestReset(client, browser, email));
            waitForLink(client, email, 2, "/reset-password#");
            for (int count = 3; count <= 4; count++) {
                CLOCK.advance(Duration.ofSeconds(45));
                assertSameNeutralResponse(cooldown, requestReset(client, browser, email));
                waitForLink(client, email, count, "/reset-password#");
            }
            CLOCK.advance(Duration.ofSeconds(45));
            assertSameNeutralResponse(cooldown, requestReset(client, browser, email));
            assertSameNeutralResponse(cooldown, requestReset(client, browser, "other-reset-budget@example.com"));
            assertProblem(requestReset(client, browser, email), 429, "rate-limited");
            assertThat(requestEmail(client, browser, "separate-verification-allowance@example.com").statusCode())
                .isEqualTo(202);
            assertThat(messages(client, email)).hasSize(4);

            CLOCK.advance(Duration.ofMinutes(42));
            assertSameNeutralResponse(cooldown, requestReset(client, browser, email));
            waitForLink(client, email, 5, "/reset-password#");
        }
    }

    @Test
    void reissuesAResetLinkAfterThirtyMinutesAndAppliesTheSignupPasswordPolicy() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "expired-reset@example.com";
            var target = signUp(client, email);
            var anonymous = csrf(client, null);
            CLOCK.advance(Duration.ofMinutes(1));
            assertThat(requestReset(client, anonymous, email).statusCode()).isEqualTo(202);
            String expired = token(waitForLink(client, email, 2, "/reset-password#"));

            CLOCK.advance(Duration.ofMinutes(30));
            String password = "A separate passphrase for a cloud";
            assertProblem(redeemReset(client, anonymous, expired, password), 422, "invalid-link");
            assertSetup(readSession(client, target.cookie()), email);
            assertThat(requestReset(client, anonymous, email).statusCode()).isEqualTo(202);
            String fresh = token(waitForLink(client, email, 3, "/reset-password#"));
            String blocked = "passwordpassword";
            var invalid = redeemReset(client, anonymous, fresh, blocked);
            assertProblem(invalid, 422, "validation-failed");
            assertThat(JSON.readTree(invalid.body()).path("errors").path(0).path("code").asString())
                .isEqualTo("password-blocked");
            assertProblem(redeemReset(client, anonymous, fresh, "🛰".repeat(129)), 422, "validation-failed");
            assertThat(redeemReset(client, anonymous, fresh, "🛰".repeat(128)).statusCode()).isEqualTo(204);
            assertSignedOut(client, anonymous.cookie());
            assertSignedOut(client, target.cookie());
            assertSetup(signIn(client, anonymous, email, "🛰".repeat(128)), email);
        }
    }

    @Test
    void anOldPasswordCannotLeaveAnActiveSessionWhenSignInAndResetOverlap() throws Exception {
        try (var client = HttpClient.newHttpClient();
             var gate = openDatabaseConnection();
             var observer = openDatabaseConnection()) {
            String email = "racing-password-reset@example.com";
            String oldPassword = "This paper plane has a blue wing";
            String newPassword = "A new passphrase for the hillside";
            var target = signUp(client, email);
            var signingIn = csrf(client, null);
            assertProblem(signIn(client, signingIn, email, "A different passphrase for the hillside"),
                401, "invalid-credentials");
            CLOCK.advance(Duration.ofMinutes(1));
            assertThat(requestReset(client, target, email).statusCode()).isEqualTo(202);
            String token = token(waitForLink(client, email, 2, "/reset-password#"));

            // Hold the failed-attempt row so sign-in pauses after checking credentials, before creating its session.
            int gatePid = lockFailedSignIn(gate, email);
            var signIn = client.sendAsync(post("/api/auth/sign-in", signingIn, Map.of(
                "email", email, "password", oldPassword)), HttpResponse.BodyHandlers.ofString());
            int signInPid = waitForBlockedQuery(observer, gatePid, "DELETE FROM accounts.sign_in_attempt%");
            var reset = client.sendAsync(resetCompletion(target, token, newPassword), HttpResponse.BodyHandlers.ofString());
            waitForBlockedQuery(observer, signInPid, "UPDATE accounts.account SET password_hash%");
            gate.commit();

            var result = signIn.get(10, TimeUnit.SECONDS);
            assertSetup(result, email);
            assertThat(reset.get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(204);
            assertSignedOut(client, sessionCookie(result));
            assertSignedOut(client, target.cookie());
            assertSetup(signIn(client, csrf(client, null), email, newPassword), email);
        }
    }

    @Test
    void revokesOnlyTheCurrentBrowserSessionOnSignOut() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "sign-out@example.com";
            var current = signUp(client, email);
            var separate = signIn(client, csrf(client, null), email, "This paper plane has a blue wing");
            assertSetup(separate, email);

            var missingCsrf = request("/api/auth/sign-out").header("Cookie", current.cookie())
                .POST(HttpRequest.BodyPublishers.noBody()).build();
            assertProblem(client.send(missingCsrf, HttpResponse.BodyHandlers.ofString()), 403, "csrf-rejected");
            var signOut = request("/api/auth/sign-out").header("Cookie", current.cookie())
                .header("X-CSRF-TOKEN", current.csrf()).POST(HttpRequest.BodyPublishers.noBody()).build();
            var response = client.send(signOut, HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).isEqualTo(204);
            assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
            assertThat(response.body()).isEmpty();
            assertSignedOut(client, current.cookie());
            assertSetup(readSession(client, sessionCookie(separate)), email);
        }
    }

    @Test
    void switchesAccountsAndOpensTheReadyViewForAnAccountWithASavedZone() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "Ready.Browser+Account@example.com";
            var device = signUp(client, email);
            var saved = setTimeZone(client, device, "Asia/Manila");
            assertThat(saved.statusCode()).isEqualTo(200);
            assertThat(saved.headers().firstValue("Cache-Control")).contains("no-store");
            assertThat(JSON.readTree(saved.body())).isEqualTo(
                JSON.createObjectNode().put("state", "ready").put("email", email).put("timeZone", "Asia/Manila"));
            assertThat(readSession(client, device.cookie()).body()).isEqualTo(saved.body());
            var oldAccount = signUp(client, "before-switch@example.com");

            var switched = signIn(client, oldAccount, email, "This paper plane has a blue wing");
            assertThat(switched.statusCode()).isEqualTo(200);
            assertThat(JSON.readTree(switched.body())).isEqualTo(
                JSON.createObjectNode().put("state", "ready").put("email", email).put("timeZone", "Asia/Manila"));
            assertSignedOut(client, oldAccount.cookie());
            assertThat(readSession(client, sessionCookie(switched)).body()).isEqualTo(switched.body());
            assertThat(readSession(client, device.cookie()).body()).isEqualTo(switched.body());
        }
    }

    @Test
    void validatesNamedTimeZonesAndRequiresAnAuthenticatedSession() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var anonymous = csrf(client, null);
            assertProblem(setTimeZone(client, anonymous, "Asia/Manila"), 401, "authentication-required");

            String email = "invalid-zone@example.com";
            var device = signUp(client, email);
            assertProblem(setTimeZone(client, new Browser(device.cookie(), anonymous.csrf()), "Asia/Manila"),
                403, "csrf-rejected");
            for (String invalidZone : List.of("Mars/Olympus", "+08:00", "", "SystemV/PST8PDT", "SystemV/EST5")) {
                var invalid = setTimeZone(client, device, invalidZone);
                assertProblem(invalid, 422, "validation-failed");
                var fieldError = JSON.readTree(invalid.body()).path("errors").path(0);
                assertThat(fieldError.path("pointer").asString()).isEqualTo("/timeZone");
                assertThat(fieldError.path("code").asString()).isEqualTo("invalid-time-zone");
            }
            assertSetup(readSession(client, device.cookie()), email);
            for (String validZone : List.of("UTC", "US/Eastern")) {
                var saved = setTimeZone(client, device, validZone);
                assertThat(saved.statusCode()).isEqualTo(200);
                assertThat(JSON.readTree(saved.body()).path("timeZone").asString()).isEqualTo(validZone);
                assertThat(readSession(client, device.cookie()).body()).isEqualTo(saved.body());
            }
        }
    }

    @Test
    void trackingAccessRequiresSetupAndResolvesTheAccountFromTheSession() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var account = signUp(client, "tracking@example.com");
            var other = signUp(client, "other-tracking@example.com");
            var requestedAccountId = UUID.randomUUID().toString();
            String path = "/api/test/tracking-account?accountId=" + requestedAccountId;
            assertProblem(client.send(request(path).GET().build(), HttpResponse.BodyHandlers.ofString()),
                401, "authentication-required");
            assertProblem(trackingAccess(client, account, path), 403, "setup-required");

            assertThat(setTimeZone(client, account, "Asia/Manila").statusCode()).isEqualTo(200);
            var ready = trackingAccess(client, account, path);
            assertThat(ready.statusCode()).isEqualTo(200);
            var data = JSON.readTree(ready.body());
            String accountId = data.path("accountId").asString();
            assertThat(UUID.fromString(accountId)).isNotEqualTo(UUID.fromString(requestedAccountId));
            assertThat(data.path("timeZone").asString()).isEqualTo("Asia/Manila");
            assertProblem(trackingAccess(client, other, path), 403, "setup-required");

            assertThat(setTimeZone(client, account, "America/New_York").statusCode()).isEqualTo(200);
            var updated = trackingAccess(client, account, path);
            assertThat(updated.statusCode()).isEqualTo(200);
            assertThat(JSON.readTree(updated.body())).isEqualTo(
                JSON.createObjectNode().put("accountId", accountId).put("timeZone", "America/New_York"));
        }
    }

    @Test
    void limitsFailedSignInsByNormalizedAddressAndSeparatelyLimitsIpTraffic() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "Retry.SignIn+Example@example.com";
            String password = "This paper plane has a blue wing";
            signUp(client, email);
            var browser = csrf(client, null);
            var unknown = signIn(client, browser, "unknown@example.com", password);
            assertProblem(unknown, 401, "invalid-credentials");
            for (String address : List.of(email, email.toLowerCase(Locale.ROOT))) {
                var invalid = signIn(client, browser, address, "This paper plane has a red wing");
                assertProblem(invalid, 401, "invalid-credentials");
                assertThat(JSON.readTree(invalid.body())).isEqualTo(JSON.readTree(unknown.body()));
            }
            var limitedAddress = signIn(client, browser, email, password);
            assertProblem(limitedAddress, 401, "invalid-credentials");
            assertThat(JSON.readTree(limitedAddress.body())).isEqualTo(JSON.readTree(unknown.body()));
            for (int count = 4; count < 8; count++) {
                assertProblem(signIn(client, browser, "unknown@example.com", password), 401, "invalid-credentials");
            }
            assertProblem(signIn(client, browser, email, password), 429, "rate-limited");
            assertProblem(signIn(client, browser, "unknown@example.com", password), 429, "rate-limited");

            CLOCK.advance(Duration.ofMinutes(2));
            assertProblem(signIn(client, browser, email, password), 401, "invalid-credentials");
            CLOCK.advance(Duration.ofMinutes(3));
            assertSetup(signIn(client, browser, email, password), email);
        }
    }

    @Test
    void requestsAnEmailAndTreatsCasingAsTheSameAddressWithoutDroppingDotsOrTags() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var browser = csrf(client, null);
            var sent = requestEmail(client, browser, "Paper.Boat+Note@example.com");
            var resend = requestEmail(client, browser, "paper.boat+note@EXAMPLE.COM");
            assertSameNeutralResponse(sent, resend);

            String distinct = "paperboat@example.com";
            assertSameNeutralResponse(sent, requestEmail(client, browser, distinct));
            String link = waitForLink(client, "Paper.Boat+Note@example.com", 1);
            assertThat(URI.create(link).getFragment()).matches("[A-Za-z0-9_-]{43}");
            assertThat(URI.create(link).getQuery()).isNull();
            assertThat(waitForLink(client, distinct, 1)).startsWith("https://localhost:8443/verify-email#");
            assertThat(messages(client, "paper.boat+note@example.com")).hasSize(1);
        }
    }

    @Test
    void completesAtMostOneAccountAcrossConcurrentLinksAndRotatesTheWinningBrowserSession() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var original = csrf(client, null);
            String firstEmail = "First.Account@example.com";
            assertThat(requestEmail(client, original, firstEmail).statusCode()).isEqualTo(202);
            String firstToken = token(waitForLink(client, firstEmail, 1));
            var first = complete(client, original, firstToken, "A distinct meadow has quiet birds");
            assertSetup(first, firstEmail);
            String firstCookie = sessionCookie(first);
            assertSignedOut(client, original.cookie());
            var originalAccount = csrf(client, firstCookie);

            String email = "Copper.River+Signup@example.com";
            String sameEmail = email.toLowerCase(Locale.ROOT);
            assertThat(requestEmail(client, originalAccount, email).statusCode()).isEqualTo(202);
            String earlierToken = token(waitForLink(client, email, 1));
            CLOCK.advance(Duration.ofSeconds(60));
            assertThat(requestEmail(client, originalAccount, sameEmail).statusCode()).isEqualTo(202);
            String laterToken = token(waitForLink(client, sameEmail, 2));
            var browser = csrf(client, null);
            assertThat(complete(client, browser, earlierToken, "passwordpassword").statusCode()).isEqualTo(422);

            var one = client.sendAsync(completion(originalAccount, earlierToken, "Where rivers turn golden"),
                HttpResponse.BodyHandlers.ofString());
            var two = client.sendAsync(completion(browser, laterToken, "A tide breaks under moonlight"),
                HttpResponse.BodyHandlers.ofString());
            var firstResult = one.get(15, TimeUnit.SECONDS);
            var secondResult = two.get(15, TimeUnit.SECONDS);
            assertThat(List.of(firstResult.statusCode(), secondResult.statusCode())).containsExactlyInAnyOrder(200, 409);

            boolean firstWon = firstResult.statusCode() == 200;
            var winner = firstWon ? firstResult : secondResult;
            var loser = firstWon ? secondResult : firstResult;
            String verified = firstWon ? email : sameEmail;
            assertSetup(winner, verified);
            assertThat(JSON.readTree(loser.body()).path("type").asString()).isEqualTo("/api/problems/account-already-exists");
            assertSignedOut(client, firstWon ? originalAccount.cookie() : browser.cookie());

            String winnerCookie = sessionCookie(winner);
            assertThat(winnerCookie).isNotEqualTo(firstWon ? originalAccount.cookie() : browser.cookie());
            assertSetup(readSession(client, winnerCookie), verified);
            assertThat(complete(client, new Browser(winnerCookie, firstWon ? originalAccount.csrf() : browser.csrf()),
                laterToken, "A password with more than fifteen letters").statusCode()).isEqualTo(403);
            var refreshed = csrf(client, winnerCookie);
            assertThat(complete(client, refreshed, firstWon ? laterToken : earlierToken,
                "Trying to replace the winning password").statusCode()).isEqualTo(409);
            assertSetup(readSession(client, winnerCookie), verified);
            CLOCK.advance(Duration.ofMinutes(1));
            String newEmail = "new@example.com";
            assertSameNeutralResponse(requestEmail(client, refreshed, sameEmail), requestEmail(client, refreshed, newEmail));
            waitForLink(client, newEmail, 1);
            assertThat(messages(client, sameEmail)).hasSize(2);
        }
    }

    @Test
    void expiresLinksAt24HoursAndAllowsAFreshLinkToReplaceAnExistingSession() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "expired@example.com";
            var anonymous = csrf(client, null);
            assertThat(requestEmail(client, anonymous, email).statusCode()).isEqualTo(202);
            String expired = token(waitForLink(client, email, 1));

            CLOCK.advance(Duration.ofDays(1));
            var otherAccount = signUp(client, "other-account@example.com");
            var unusable = complete(client, otherAccount, expired, "A separate passphrase for a cloud");
            assertThat(unusable.statusCode()).isEqualTo(422);
            assertThat(JSON.readTree(unusable.body()).path("type").asString()).isEqualTo("/api/problems/invalid-link");
            assertSetup(readSession(client, otherAccount.cookie()), "other-account@example.com");

            assertThat(requestEmail(client, otherAccount, email).statusCode()).isEqualTo(202);
            String fresh = token(waitForLink(client, email, 2));
            assertThat(complete(client, otherAccount, fresh, "fourteen-chars").statusCode()).isEqualTo(422);
            assertThat(complete(client, otherAccount, fresh, "🛰".repeat(129)).statusCode()).isEqualTo(422);
            var completed = complete(client, otherAccount, fresh, "🛰".repeat(128));
            assertSetup(completed, email);
            assertSignedOut(client, otherAccount.cookie());
            assertSetup(readSession(client, sessionCookie(completed)), email);
        }
    }

    @Test
    void enforcesTheConfiguredAddressRollingWindowAndIpBudget() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var browser = csrf(client, null);
            String address = "address-limit@example.com";
            for (int count = 1; count <= 4; count++) {
                assertThat(requestEmail(client, browser, address).statusCode()).isEqualTo(202);
                waitForLink(client, address, count);
                CLOCK.advance(Duration.ofMinutes(1));
            }
            var limitedAddress = requestEmail(client, browser, address);
            assertThat(limitedAddress.statusCode()).isEqualTo(202);
            for (int count = 1; count <= 5; count++) {
                assertSameNeutralResponse(limitedAddress, requestEmail(client, browser, "ip-limit-" + count + "@example.com"));
            }
            var limitedIp = requestEmail(client, browser, "new-after-limit@example.com");
            assertThat(limitedIp.statusCode()).isEqualTo(429);
            assertThat(JSON.readTree(limitedIp.body()).path("type").asString()).isEqualTo("/api/problems/rate-limited");
            assertThat(messages(client, address)).hasSize(4);

            CLOCK.advance(Duration.ofMinutes(41));
            assertThat(requestEmail(client, browser, address).statusCode()).isEqualTo(202);
            waitForLink(client, address, 5);
        }
    }

    @Test
    void expiresAccountsAfterInactivityOrAtTheAbsoluteSessionLimit() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String idleEmail = "idle@example.com";
            signUp(client, idleEmail);
            var idle = signIn(client, csrf(client, null), idleEmail, "This paper plane has a blue wing");
            assertSetup(idle, idleEmail);
            var active = signUp(client, "active@example.com");
            CLOCK.advance(Duration.ofHours(23));
            assertSetup(readSession(client, active.cookie()), "active@example.com");
            CLOCK.advance(Duration.ofHours(1));
            assertSignedOut(client, sessionCookie(idle));
            for (int day = 1; day < 7; day++) {
                CLOCK.advance(Duration.ofHours(20));
                assertSetup(readSession(client, active.cookie()), "active@example.com");
            }
            CLOCK.advance(Duration.ofHours(23));
            assertSetup(readSession(client, active.cookie()), "active@example.com");
            CLOCK.advance(Duration.ofHours(1));
            assertSignedOut(client, active.cookie());
        }
    }

    @Test
    void bindsCsrfToAnAnonymousBrowserSessionBeforeAcceptingWrites() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var response = client.send(request("/api/csrf").GET().build(), HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).isEqualTo(200);
            assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
            assertThat(response.body()).contains("\"token\":", "\"session\":{\"state\":\"signedOut\"}");
            String cookie = response.headers().firstValue("Set-Cookie").orElseThrow();
            assertThat(cookie).startsWith("__Host-tandaan-session=")
                .contains("Path=/", "Secure", "HttpOnly", "SameSite=Lax")
                .doesNotContain("Domain=");

            var signup = request("/api/auth/verification/request")
                .header("Cookie", cookie.split(";", 2)[0])
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("{\"email\":\"person@example.com\"}"))
                .build();
            var rejected = client.send(signup, HttpResponse.BodyHandlers.ofString());
            assertThat(rejected.statusCode()).isEqualTo(403);
            assertThat(rejected.headers().firstValue("Cache-Control")).contains("no-store");
            assertThat(rejected.headers().firstValue("Content-Type")).hasValueSatisfying(
                value -> assertThat(value).startsWith("application/problem+json"));
            assertThat(rejected.body()).contains("/api/problems/csrf-rejected");
        }
    }

    @Test
    void createsTheModuleSchemasOnStartup() throws Exception {
        try (var connection = postgres.createConnection("");
             var schemas = connection.getMetaData().getSchemas()) {
            var names = new ArrayList<String>();
            while (schemas.next()) {
                names.add(schemas.getString("TABLE_SCHEM"));
            }
            assertThat(names).contains("accounts", "tracking");
        }
    }

    @Test
    void returnsTheSignedOutSession() throws Exception {
        var request = request("/api/session")
            .GET()
            .build();
        try (var client = HttpClient.newHttpClient()) {
            var response = client.send(request, HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).isEqualTo(200);
            assertThat(response.headers().firstValue("Content-Type")).hasValueSatisfying(
                value -> assertThat(value).startsWith("application/json"));
            assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
            assertThat(response.body()).isEqualTo("{\"state\":\"signedOut\"}");
        }
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path));
    }

    @Test
    void startsOneTimerAndReturnsItToTheSameAccount() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            String email = "timer-start@example.com";
            var account = signUp(client, email);
            var current = "/api/timers/current";
            assertProblem(client.send(request(current).build(), HttpResponse.BodyHandlers.ofString()),
                401, "authentication-required");
            assertProblem(trackingAccess(client, account, current), 403, "setup-required");
            assertThat(setTimeZone(client, account, "Asia/Manila").statusCode()).isEqualTo(200);

            var initial = trackingJsonResponse(trackingAccess(client, account, current));
            assertThat(initial.required("runningTimer").isNull()).isTrue();
            assertThat(Instant.parse(initial.required("serverNow").asString())).isNotNull();

            var start = startTimer(account, UUID.randomUUID());
            assertProblem(client.send(post("/api/timers/start", account, Map.of("actionId", "1-1-1-1-1")),
                HttpResponse.BodyHandlers.ofString()), 400, "malformed-request");
            assertProblem(client.send(request("/api/timers/start").header("Cookie", account.cookie())
                .POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString()),
                403, "csrf-rejected");
            var accepted = trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()));
            assertThat(UUID.fromString(accepted.required("timerId").asString())).isNotNull();
            var running = trackingJsonResponse(trackingAccess(client, account, current));
            assertThat(running.required("runningTimer")).isEqualTo(accepted);
            assertThat(Instant.parse(running.required("serverNow").asString()))
                .isAfterOrEqualTo(Instant.parse(accepted.required("startedAt").asString()));

            var leave = request("/api/auth/sign-out").header("Cookie", account.cookie())
                .header("X-CSRF-TOKEN", account.csrf()).POST(HttpRequest.BodyPublishers.noBody()).build();
            assertThat(client.send(leave, HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(204);
            assertProblem(trackingAccess(client, account, current), 401, "authentication-required");
            var signIn = signIn(client, csrf(client, null), email, "This paper plane has a blue wing");
            assertThat(signIn.statusCode()).isEqualTo(200);
            Browser returning = csrf(client, sessionCookie(signIn));
            assertThat(trackingJsonResponse(trackingAccess(client, returning, current)).required("runningTimer"))
                .isEqualTo(accepted);
        }
    }

    @Test
    void savesOneEntryAndReplaysOriginalOutcomesWithoutStoppingANewerTimer() throws Exception {
        try (var client = HttpClient.newHttpClient(); var connection = openDatabaseConnection()) {
            var account = readyAccount(client, "timer-stop@example.com");
            var start = startTimer(account, UUID.randomUUID());
            var started = trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()));
            var anotherStart = startTimer(account, UUID.randomUUID());
            assertThat(trackingJsonResponse(client.send(anotherStart, HttpResponse.BodyHandlers.ofString()))).isEqualTo(started);

            var stop = stopTimer(account, started.required("timerId").asString());
            var stopped = trackingJsonResponse(client.send(stop, HttpResponse.BodyHandlers.ofString()));
            assertThat(stopped.required("timerId")).isEqualTo(started.required("timerId"));
            assertThat(stopped.required("startedAt")).isEqualTo(started.required("startedAt"));
            assertThat(Instant.parse(stopped.required("stoppedAt").asString()))
                .isAfter(Instant.parse(stopped.required("startedAt").asString()));
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer")
                .isNull()).isTrue();

            try (var entries = connection.prepareStatement("""
                SELECT entry_id, start_at, end_at, description, version
                FROM tracking.time_entry WHERE account_id = (SELECT id FROM accounts.account WHERE email = ?)
                """)) {
                entries.setString(1, "timer-stop@example.com");
                try (var row = entries.executeQuery()) {
                    assertThat(row.next()).isTrue();
                    assertThat(row.getObject("entry_id", UUID.class).toString())
                        .isEqualTo(stopped.required("timeEntryId").asString());
                    assertThat(row.getTimestamp("start_at").toInstant())
                        .isEqualTo(Instant.parse(stopped.required("startedAt").asString()));
                    assertThat(row.getTimestamp("end_at").toInstant())
                        .isEqualTo(Instant.parse(stopped.required("stoppedAt").asString()));
                    assertThat(row.getString("description")).isNull();
                    assertThat(row.getLong("version")).isEqualTo(1);
                    assertThat(row.next()).isFalse();
                }
            }

            var newer = trackingJsonResponse(client.send(startTimer(account, UUID.randomUUID()), HttpResponse.BodyHandlers.ofString()));
            assertThat(newer.required("timerId")).isNotEqualTo(started.required("timerId"));
            String path = "/api/time-entries/" + stopped.required("timeEntryId").asString();
            String tag = trackingAccess(client, account, path).headers().firstValue("ETag").orElseThrow();
            assertThat(deleteEntry(client, account, path, tag).statusCode()).isEqualTo(204);
            assertThat(trackingJsonResponse(client.send(stop, HttpResponse.BodyHandlers.ofString()))).isEqualTo(stopped);
            assertThat(trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()))).isEqualTo(started);
            assertThat(trackingJsonResponse(client.send(anotherStart, HttpResponse.BodyHandlers.ofString()))).isEqualTo(started);
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(newer);
            assertProblem(trackingAccess(client, account, path), 404, "not-found");
        }
    }

    @Test
    void serializesConcurrentFirstStartsAndStopsWhileAnotherAccountWritesIndependently() throws Exception {
        try (var client = HttpClient.newHttpClient();
             var gate = openDatabaseConnection();
             var observer = openDatabaseConnection()) {
            String email = "timer-concurrent@example.com";
            var account = readyAccount(client, email);
            var other = readyAccount(client, "timer-isolated@example.com");
            UUID accountId = accountId(observer, email);
            UUID actionId = UUID.randomUUID();

            int gatePid = lockTrackingWrite(gate, accountId, "SELECT pg_backend_pid() FROM accounts.account WHERE id = ? FOR UPDATE");
            var first = client.sendAsync(startTimer(account, actionId), HttpResponse.BodyHandlers.ofString());
            int firstPid = waitForBlockedQuery(observer, gatePid, "INSERT INTO tracking.account_lock%");
            var second = client.sendAsync(startTimer(account, UUID.randomUUID()), HttpResponse.BodyHandlers.ofString());
            waitForBlockedQuery(observer, firstPid, "INSERT INTO tracking.account_lock%");

            var otherStarted = trackingJsonResponse(client.sendAsync(startTimer(other, actionId), HttpResponse.BodyHandlers.ofString())
                .get(10, TimeUnit.SECONDS));
            Instant readyToUnlock = databaseNow(observer);
            gate.commit();

            var started = trackingJsonResponse(first.get(10, TimeUnit.SECONDS));
            assertThat(trackingJsonResponse(second.get(10, TimeUnit.SECONDS))).isEqualTo(started);
            assertThat(Instant.parse(started.required("startedAt").asString())).isAfterOrEqualTo(readyToUnlock);
            String timerId = started.required("timerId").asString();
            assertThat(otherStarted.required("timerId").asString()).isNotEqualTo(timerId);
            var crossAccountStop = stopTimer(other, timerId);
            var missing = client.send(crossAccountStop, HttpResponse.BodyHandlers.ofString());
            assertProblem(missing, 404, "not-found");

            gatePid = lockTrackingWrite(gate, accountId,
                "SELECT pg_backend_pid() FROM tracking.account_lock WHERE account_id = ? FOR UPDATE");
            var stop = stopTimer(account, timerId);
            var stopping = client.sendAsync(stop, HttpResponse.BodyHandlers.ofString());
            int stoppingPid = waitForBlockedQuery(observer, gatePid, "SELECT account_id FROM tracking.account_lock%");
            var alsoStopping = client.sendAsync(stop, HttpResponse.BodyHandlers.ofString());
            waitForBlockedQuery(observer, stoppingPid, "SELECT account_id FROM tracking.account_lock%");
            readyToUnlock = databaseNow(observer);
            gate.commit();

            var stopped = trackingJsonResponse(stopping.get(10, TimeUnit.SECONDS));
            assertThat(trackingJsonResponse(alsoStopping.get(10, TimeUnit.SECONDS))).isEqualTo(stopped);
            assertThat(Instant.parse(stopped.required("stoppedAt").asString())).isAfterOrEqualTo(readyToUnlock);
            assertThat(countTimeEntries(observer, accountId)).isEqualTo(1);
            var foreignReplay = client.send(crossAccountStop, HttpResponse.BodyHandlers.ofString());
            assertProblem(foreignReplay, 404, "not-found");
            assertThat(foreignReplay.body()).isEqualTo(missing.body());
            assertThat(trackingJsonResponse(trackingAccess(client, other, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(otherStarted);
        }
    }

    @Test
    void aClockBehindTheLatestEntryAllowsTheSameStartToRetry() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            String email = "timer-start-clock@example.com";
            var account = readyAccount(client, email);
            UUID accountId = accountId(database, email);
            UUID entryId = UUID.randomUUID();
            updateTracking(database, "INSERT INTO tracking.account_lock VALUES (?)", accountId);
            updateTracking(database, """
                INSERT INTO tracking.time_entry (account_id, entry_id, start_at, end_at)
                VALUES (?, ?, clock_timestamp() - interval '1 day', clock_timestamp() + interval '1 day')
                """, accountId, entryId);

            var start = startTimer(account, UUID.randomUUID());
            assertProblem(client.send(start, HttpResponse.BodyHandlers.ofString()), 503, "retryable-clock");
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer")
                .isNull()).isTrue();
            assertThat(countTimeEntries(database, accountId)).isEqualTo(1);

            updateTracking(database, "DELETE FROM tracking.time_entry WHERE account_id = ? AND entry_id = ?", accountId, entryId);
            var started = trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()));
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(started);
        }
    }

    @Test
    void aClockBehindTheRunningTimerAllowsTheSameStopToRetry() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            String email = "timer-stop-clock@example.com";
            var account = readyAccount(client, email);
            UUID accountId = accountId(database, email);
            UUID timerId = UUID.randomUUID();
            updateTracking(database, "INSERT INTO tracking.account_lock VALUES (?)", accountId);
            updateTracking(database, """
                INSERT INTO tracking.timer_run (account_id, timer_id, started_at)
                VALUES (?, ?, clock_timestamp() + interval '1 day')
                """, accountId, timerId);
            var original = trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer");
            var stop = stopTimer(account, timerId.toString());
            assertProblem(client.send(stop, HttpResponse.BodyHandlers.ofString()), 503, "retryable-clock");
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(original);
            assertThat(countTimeEntries(database, accountId)).isZero();

            // Restore the relative ordering after simulating a database clock that moved backwards.
            updateTracking(database, """
                UPDATE tracking.timer_run SET started_at = clock_timestamp() - interval '1 second'
                WHERE account_id = ? AND timer_id = ?
                """, accountId, timerId);
            var stopped = trackingJsonResponse(client.send(stop, HttpResponse.BodyHandlers.ofString()));
            assertThat(stopped.required("timerId").asString()).isEqualTo(timerId.toString());
            assertThat(countTimeEntries(database, accountId)).isEqualTo(1);
        }
    }

    @Test
    void rollsBackStartWhenSavingItsReceiptFails() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection();
             var statement = database.createStatement()) {
            String email = "timer-start-rollback@example.com";
            var account = readyAccount(client, email);
            UUID accountId = accountId(database, email);
            UUID actionId = UUID.randomUUID();
            var start = startTimer(account, actionId);
            statement.execute("""
                ALTER TABLE tracking.timer_start_receipt ADD CONSTRAINT reject_test_start_receipt
                CHECK (action_id <> '%s')
                """.formatted(actionId));
            try {
                assertThat(client.send(start, HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(500);
                assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current"))
                    .required("runningTimer").isNull()).isTrue();
                assertThat(countTimeEntries(database, accountId)).isZero();
                assertThat(countStartReceipts(database, accountId)).isZero();
            } finally {
                statement.execute("ALTER TABLE tracking.timer_start_receipt DROP CONSTRAINT reject_test_start_receipt");
            }

            var started = trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()));
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(started);
            assertThat(trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()))).isEqualTo(started);
            assertThat(countStartReceipts(database, accountId)).isEqualTo(1);
            assertThat(countTimeEntries(database, accountId)).isZero();
        }
    }

    @Test
    void rollsBackStopWhenSavingTheTimeEntryFails() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            String email = "timer-stop-rollback@example.com";
            var account = readyAccount(client, email);
            UUID accountId = accountId(database, email);
            var start = startTimer(account, UUID.randomUUID());
            var started = trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()));
            UUID existingEntry = UUID.randomUUID();
            // Bypass the application invariant to make PostgreSQL reject the new Time Entry.
            updateTracking(database, """
                INSERT INTO tracking.time_entry (account_id, entry_id, start_at, end_at)
                VALUES (?, ?, ?, clock_timestamp() + interval '1 hour')
                """, accountId, existingEntry, OffsetDateTime.parse(started.required("startedAt").asString()));
            var stop = stopTimer(account, started.required("timerId").asString());

            assertThat(client.send(stop, HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(500);
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(started);
            assertThat(trackingJsonResponse(client.send(start, HttpResponse.BodyHandlers.ofString()))).isEqualTo(started);
            assertThat(countTimeEntries(database, accountId)).isEqualTo(1);

            updateTracking(database, "DELETE FROM tracking.time_entry WHERE account_id = ? AND entry_id = ?",
                accountId, existingEntry);
            assertThat(trackingJsonResponse(client.send(stop, HttpResponse.BodyHandlers.ofString())).required("timeEntryId").asString())
                .isNotEqualTo(existingEntry.toString());
            assertThat(countTimeEntries(database, accountId)).isEqualTo(1);
        }
    }

    @Test
    void readsAWholeTimeEntryWithAStrongTagOnlyForItsAccount() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var owner = readyAccount(client, "entry-owner@example.com");
            var other = readyAccount(client, "entry-other@example.com");
            var started = trackingJsonResponse(client.send(startTimer(owner, UUID.randomUUID()), HttpResponse.BodyHandlers.ofString()));
            var stopped = trackingJsonResponse(client.send(stopTimer(owner, started.required("timerId").asString()),
                HttpResponse.BodyHandlers.ofString()));
            String path = "/api/time-entries/" + stopped.required("timeEntryId").asString();

            var response = trackingAccess(client, owner, path);
            var entry = trackingJsonResponse(response);
            assertThat(entry.required("entryId")).isEqualTo(stopped.required("timeEntryId"));
            assertThat(entry.required("startAt")).isEqualTo(stopped.required("startedAt"));
            assertThat(entry.required("endAt")).isEqualTo(stopped.required("stoppedAt"));
            assertThat(entry.required("description").isNull()).isTrue();
            String tag = response.headers().firstValue("ETag").orElseThrow();
            assertThat(tag).startsWith("\"").endsWith("\"").hasSizeGreaterThan(2);
            assertThat(entry.required("etag").asString()).isEqualTo(tag);

            var forbidden = trackingAccess(client, other, path);
            var missing = trackingAccess(client, owner, "/api/time-entries/" + UUID.randomUUID());
            assertProblem(forbidden, 404, "not-found");
            assertProblem(missing, 404, "not-found");
            var forbiddenProblem = JSON.readTree(forbidden.body());
            var missingProblem = JSON.readTree(missing.body());
            for (String field : List.of("title", "status", "detail")) {
                assertThat(forbiddenProblem.required(field)).isEqualTo(missingProblem.required(field));
            }
            assertProblem(trackingAccess(client, owner, "/api/time-entries/1-1-1-1-1"), 400, "malformed-request");
        }
    }

    @Test
    void editsAnOvernightEntryWithItsCurrentTagAndPreservesTheUntouchedEndpoint() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            String email = "edit-precise@example.com";
            var account = readyAccount(client, email);
            var other = readyAccount(client, "edit-other@example.com");
            UUID entryId = seedEntry(database, accountId(database, email),
                "2025-12-14T15:59:59.250001Z", "2025-12-14T16:00:00.750001Z", "Original");
            String path = "/api/time-entries/" + entryId;
            var original = trackingJsonResponse(trackingAccess(client, account, path));
            String etag = original.required("etag").asString();
            String change = """
                {"timeZone":"Asia/Manila","end":{"localDateTime":"2025-12-15T00:00:02"},"description":null}
                """;

            assertProblem(patchEntry(client, account, path, null, change), 428, "precondition-required");
            assertProblem(patchEntry(client, other, path, etag, change), 404, "not-found");
            var response = patchEntry(client, account, path, etag, change);
            var edited = trackingJsonResponse(response);
            assertThat(edited.required("startAt").asString()).isEqualTo("2025-12-14T15:59:59.250001Z");
            assertThat(edited.required("endAt").asString()).isEqualTo("2025-12-14T16:00:02Z");
            assertThat(edited.required("description").isNull()).isTrue();
            assertThat(edited.required("etag").asString()).isNotEqualTo(etag);
            assertThat(response.headers().firstValue("ETag")).contains(edited.required("etag").asString());
            assertProblem(patchEntry(client, account, path, etag, change), 412, "stale-time-entry");
            var days = trackingJsonResponse(trackingAccess(client, account,
                "/api/history?through=2025-12-15")).required("days");
            assertThat(days.get(0).required("totalMicros").asLong()).isEqualTo(2_000_000L);
            assertThat(days.get(1).required("totalMicros").asLong()).isEqualTo(749_999L);
        }
    }

    @Test
    void acceptsOnlyOneOfTwoConcurrentEditsUsingTheSameTag() throws Exception {
        try (var client = HttpClient.newHttpClient();
             var gate = openDatabaseConnection();
             var observer = openDatabaseConnection()) {
            var email = "edit-concurrent@example.com";
            var account = readyAccount(client, email);
            var added = trackingJsonResponse(client.send(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-01-01T08:00:00", "2020-01-01T08:30:00")), HttpResponse.BodyHandlers.ofString()));
            String path = "/api/time-entries/" + added.required("timeEntryId").asString();
            String tag = trackingAccess(client, account, path).headers().firstValue("ETag").orElseThrow();
            var accountId = accountId(observer, email);

            int gatePid = lockTrackingWrite(gate, accountId,
                "SELECT pg_backend_pid() FROM tracking.account_lock WHERE account_id = ? FOR UPDATE");
            var first = client.sendAsync(patchEntry(account, path, tag, """
                {"description":"First edit"}
                """), HttpResponse.BodyHandlers.ofString());
            int firstPid = waitForBlockedQuery(observer, gatePid, "SELECT account_id FROM tracking.account_lock%");
            var second = client.sendAsync(patchEntry(account, path, tag, """
                {"description":"Second edit"}
                """), HttpResponse.BodyHandlers.ofString());
            waitForBlockedQuery(observer, firstPid, "SELECT account_id FROM tracking.account_lock%");
            gate.commit();

            var accepted = trackingJsonResponse(first.get(10, TimeUnit.SECONDS));
            assertThat(accepted.required("description").asString()).isEqualTo("First edit");
            assertThat(accepted.required("etag").asString()).isNotEqualTo(tag);
            assertProblem(second.get(10, TimeUnit.SECONDS), 412, "stale-time-entry");
            assertThat(trackingJsonResponse(trackingAccess(client, account, path))).isEqualTo(accepted);
        }
    }

    @Test
    void keepsOriginalAddAndStopReceiptsAfterEdits() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var account = readyAccount(client, "edit-receipts@example.com");
            var add = addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-04-08T23:30:00", "2020-04-09T00:10:00"));
            var receipt = trackingJsonResponse(client.send(add, HttpResponse.BodyHandlers.ofString()));
            String manualPath = "/api/time-entries/" + receipt.required("timeEntryId").asString();
            String manualTag = trackingAccess(client, account, manualPath).headers().firstValue("ETag").orElseThrow();
            var editedManual = trackingJsonResponse(patchEntry(client, account, manualPath, manualTag, """
                {"timeZone":"Asia/Manila","start":{"localDateTime":"2020-04-08T23:25:00"}}
                """));

            var started = trackingJsonResponse(client.send(startTimer(account, UUID.randomUUID()),
                HttpResponse.BodyHandlers.ofString()));
            var stop = stopTimer(account, started.required("timerId").asString());
            var completion = trackingJsonResponse(client.send(stop, HttpResponse.BodyHandlers.ofString()));
            String timerPath = "/api/time-entries/" + completion.required("timeEntryId").asString();
            String timerTag = trackingAccess(client, account, timerPath).headers().firstValue("ETag").orElseThrow();
            var running = trackingJsonResponse(client.send(startTimer(account, UUID.randomUUID()),
                HttpResponse.BodyHandlers.ofString()));
            var editedTimer = trackingJsonResponse(patchEntry(client, account, timerPath, timerTag, """
                {"description":"Measured work"}
                """));

            assertThat(editedTimer.required("startAt")).isEqualTo(completion.required("startedAt"));
            assertThat(editedTimer.required("endAt")).isEqualTo(completion.required("stoppedAt"));
            assertThat(trackingJsonResponse(client.send(add, HttpResponse.BodyHandlers.ofString()))).isEqualTo(receipt);
            assertThat(trackingJsonResponse(client.send(stop, HttpResponse.BodyHandlers.ofString()))).isEqualTo(completion);
            assertThat(trackingJsonResponse(trackingAccess(client, account, manualPath))).isEqualTo(editedManual);
            assertThat(trackingJsonResponse(trackingAccess(client, account, timerPath))).isEqualTo(editedTimer);
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(running);
        }
    }

    @Test
    void validatesChangedIntervalsButAcceptsDescriptionEditsWhenTheClockIsBehind() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            String email = "edit-validation@example.com";
            var account = readyAccount(client, email);
            UUID accountId = accountId(database, email);
            UUID entryId = seedEntry(database, accountId,
                "2020-04-08T15:00:00Z", "2020-04-08T15:25:00Z", "Historical entry");
            seedEntry(database, accountId, "2020-04-08T15:30:00Z", "2020-04-08T15:40:00Z", "Another entry");
            String path = "/api/time-entries/" + entryId;
            String tag = trackingAccess(client, account, path).headers().firstValue("ETag").orElseThrow();
            assertProblem(patchEntry(client, account, path, tag, """
                {"timeZone":"Etc/UTC","end":{"localDateTime":"2020-04-08T23:35:00"}}
                """), 409, "time-zone-changed");
            assertProblem(patchEntry(client, account, path, tag, """
                {"timeZone":"Asia/Manila","end":{"localDateTime":"2020-04-08T23:35:00"}}
                """), 409, "time-entry-overlap");
            assertProblem(patchEntry(client, account, path, tag, """
                {"timeZone":"Asia/Manila","end":{"localDateTime":"2020-04-08T23:00:00"}}
                """), 422, "validation-failed");

            var timer = trackingJsonResponse(client.send(startTimer(account, UUID.randomUUID()),
                HttpResponse.BodyHandlers.ofString()));
            updateTracking(database, "UPDATE tracking.timer_run SET started_at = ? WHERE timer_id = ?",
                OffsetDateTime.parse("2020-04-08T15:50:00Z"), UUID.fromString(timer.required("timerId").asString()));
            assertProblem(patchEntry(client, account, path, tag, """
                {"timeZone":"Asia/Manila","start":{"localDateTime":"2020-04-08T23:45:00"},
                 "end":{"localDateTime":"2020-04-08T23:55:00"}}
                """), 409, "running-timer-conflict");

            // An existing interval can be ahead of the current clock after a rollback.
            Instant futureStart = databaseNow(database).plusSeconds(3_600);
            UUID futureEntry = seedEntry(database, accountId, futureStart.toString(), futureStart.plusSeconds(60).toString(),
                "Clock rollback");
            String futurePath = "/api/time-entries/" + futureEntry;
            var original = trackingJsonResponse(trackingAccess(client, account, futurePath));
            var edited = trackingJsonResponse(patchEntry(client, account, futurePath, original.required("etag").asString(),
                """
                {"description":"Corrected description"}
                """));
            assertThat(edited.required("startAt")).isEqualTo(original.required("startAt"));
            assertThat(edited.required("endAt")).isEqualTo(original.required("endAt"));
            assertThat(edited.required("description").asString()).isEqualTo("Corrected description");
        }
    }

    @Test
    void deletesBothOvernightPortionsOnlyWithTheOwnersCurrentStrongTag() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var owner = readyAccount(client, "delete-owner@example.com");
            var other = readyAccount(client, "delete-other@example.com");
            var setup = signUp(client, "delete-setup@example.com");
            var body = missedEntry(UUID.randomUUID(), "Asia/Manila", "2020-04-08T23:30:00", "2020-04-09T00:10:00");
            var added = trackingJsonResponse(client.send(addEntry(owner, body), HttpResponse.BodyHandlers.ofString()));
            String path = "/api/time-entries/" + added.required("timeEntryId").asString();
            String historyPath = "/api/history?through=2020-04-09";
            var before = trackingJsonResponse(trackingAccess(client, owner, historyPath)).required("days");
            assertThat(before.get(0).required("totalMicros").asLong()).isEqualTo(600_000_000L);
            assertThat(before.get(1).required("totalMicros").asLong()).isEqualTo(1_800_000_000L);
            var entry = before.get(0).required("portions").get(0).required("timeEntry");
            String etag = entry.required("etag").asString();
            assertThat(before.get(1).required("portions").get(0).required("timeEntry")).isEqualTo(entry);

            assertProblem(deleteEntry(client, owner, path, null), 428, "precondition-required");
            assertProblem(deleteEntry(client, owner, path, "*"), 428, "precondition-required");
            assertProblem(deleteEntry(client, owner, path, "W/" + etag), 428, "precondition-required");
            assertProblem(deleteEntry(client, owner, path, etag + ", \"other\""), 428, "precondition-required");
            assertProblem(deleteEntry(client, owner, path, "invalid"), 400, "malformed-request");
            assertProblem(deleteEntry(client, new Browser(owner.cookie(), "invalid"), path, etag), 403, "csrf-rejected");
            assertProblem(deleteEntry(client, setup, path, etag), 403, "setup-required");
            assertProblem(deleteEntry(client, other, path, etag), 404, "not-found");
            assertProblem(deleteEntry(client, owner, path, "\"obsolete\""), 412, "stale-time-entry");
            assertThat(trackingJsonResponse(trackingAccess(client, owner, path))).isEqualTo(entry);

            var running = trackingJsonResponse(client.send(startTimer(owner, UUID.randomUUID()),
                HttpResponse.BodyHandlers.ofString()));
            var deleted = deleteEntry(client, owner, path, etag);
            assertThat(deleted.statusCode()).withFailMessage(deleted.body()).isEqualTo(204);
            assertThat(deleted.body()).isEmpty();
            assertThat(deleted.headers().firstValue("Cache-Control")).contains("no-store");
            assertProblem(trackingAccess(client, owner, path), 404, "not-found");
            assertProblem(deleteEntry(client, owner, path, etag), 404, "not-found");

            var after = trackingJsonResponse(trackingAccess(client, owner, historyPath)).required("days");
            for (int date = 0; date < 2; date++) {
                assertThat(after.get(date).required("totalMicros").asLong()).isZero();
                assertThat(after.get(date).required("portions").size()).isZero();
            }
            assertThat(trackingJsonResponse(trackingAccess(client, owner, "/api/timers/current")).required("runningTimer"))
                .isEqualTo(running);
            assertThat(trackingJsonResponse(client.send(addEntry(owner, body), HttpResponse.BodyHandlers.ofString())))
                .isEqualTo(added);
            assertProblem(trackingAccess(client, owner, path), 404, "not-found");
        }
    }

    @Test
    void browsesSevenCalendarDaysWithClippedEntriesAndAccountScopedContinuation() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            var account = readyAccount(client, "history-owner@example.com");
            readyAccount(client, "history-other@example.com");
            UUID accountId = accountId(database, "history-owner@example.com");
            UUID overnight = seedEntry(database, accountId, "2025-12-14T15:59:59.250000Z",
                "2025-12-14T16:00:00.750000Z", "Overnight");
            seedEntry(database, accountId, "2025-12-14T16:00:00.750000Z",
                "2025-12-14T16:00:01.500000Z", "Adjacent");
            seedEntry(database, accountId, "2025-12-08T15:58:00Z", "2025-12-08T16:00:00Z", null);
            seedEntry(database, accountId(database, "history-other@example.com"),
                "2025-12-07T15:00:00Z", "2025-12-07T16:00:00Z", "Private");

            var page = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2025-12-15"));
            assertThat(page.required("timeZone").asString()).isEqualTo("Asia/Manila");
            assertThat(page.required("from").asString()).isEqualTo("2025-12-09");
            assertThat(page.required("through").asString()).isEqualTo("2025-12-15");
            assertThat(page.required("days").size()).isEqualTo(7);
            var first = page.required("days").required(0);
            assertThat(first.required("date").asString()).isEqualTo("2025-12-15");
            assertThat(first.required("totalMicros").asLong()).isEqualTo(1_500_000);
            var portions = first.required("portions");
            assertThat(portions.size()).isEqualTo(2);
            assertThat(portions.required(0).required("timeEntry").required("description").asString()).isEqualTo("Adjacent");
            var morning = portions.required(1);
            assertThat(morning.required("startAt").asString()).isEqualTo("2025-12-14T16:00:00Z");
            assertThat(morning.required("durationMicros").asLong()).isEqualTo(750_000);
            assertThat(morning.required("timeEntry")).isEqualTo(trackingJsonResponse(trackingAccess(client, account,
                "/api/time-entries/" + overnight)));
            var evening = page.required("days").required(1);
            assertThat(evening.required("date").asString()).isEqualTo("2025-12-14");
            assertThat(evening.required("totalMicros").asLong()).isEqualTo(750_000);
            assertThat(evening.required("portions").required(0).required("endAt").asString())
                .isEqualTo("2025-12-14T16:00:00Z");
            var empty = page.required("days").required(6);
            assertThat(empty.required("date").asString()).isEqualTo("2025-12-09");
            assertThat(empty.required("totalMicros").asLong()).isZero();
            assertThat(empty.required("portions").isEmpty()).isTrue();
            assertThat(page.required("next")).isEqualTo(
                JSON.createObjectNode().put("through", "2025-12-08").put("timeZone", "Asia/Manila"));

            String continuation = "/api/history?through=2025-12-08&timeZone=Asia%2FManila";
            var older = trackingJsonResponse(trackingAccess(client, account, continuation));
            assertThat(older.required("days").required(0).required("totalMicros").asLong()).isEqualTo(120_000_000);
            assertThat(older.required("days").required(1).required("portions").isEmpty()).isTrue();
            assertThat(older.required("next").isNull()).isTrue();

            assertThat(setTimeZone(client, account, "Pacific/Kiritimati").statusCode()).isEqualTo(200);
            var invalidated = trackingAccess(client, account, continuation);
            assertProblem(invalidated, 409, "time-zone-changed");
            assertThat(JSON.readTree(invalidated.body()).required("currentTimeZone").asString()).isEqualTo("Pacific/Kiritimati");
            var today = trackingJsonResponse(trackingAccess(client, account, "/api/history"));
            assertThat(today.required("through").asString())
                .isEqualTo(CLOCK.instant().atZone(ZoneId.of("Pacific/Kiritimati")).toLocalDate().toString());
            var regrouped = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2025-12-15"));
            assertThat(regrouped.required("days").required(0).required("totalMicros").asLong()).isEqualTo(2_250_000);
            assertProblem(trackingAccess(client, account, "/api/history?through=2025-02-29"), 400, "malformed-request");
            assertProblem(trackingAccess(client, account, "/api/history?through="), 400, "malformed-request");

            seedEntry(database, accountId, "-0001-12-20T00:00:00Z", "-0001-12-20T01:00:00Z", null);
            var earliest = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=0000-01-07"));
            assertThat(earliest.required("from").asString()).isEqualTo("0000-01-01");
            assertThat(earliest.required("next").isNull()).isTrue();
            assertProblem(trackingAccess(client, account, "/api/history?through=0000-01-06"), 400, "malformed-request");
        }
    }

    @Test
    void followsOffsetTransitionsWhenACalendarDayRecursOrIsSkipped() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            String email = "history-offsets@example.com";
            var account = readyAccount(client, email);
            UUID accountId = accountId(database, email);
            assertThat(setTimeZone(client, account, "Etc/UTC").statusCode()).isEqualTo(200);
            var recorded = trackingJsonResponse(client.send(addEntry(account, missedEntry(UUID.randomUUID(), "Etc/UTC",
                "2010-11-07T02:29:00", "2010-11-07T03:31:00")), HttpResponse.BodyHandlers.ofString()));
            var repeated = recorded.required("timeEntryId");
            var before = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2010-11-07"))
                .required("days").required(0);
            assertThat(before.required("totalMicros").asLong()).isEqualTo(3_720_000_000L);
            assertThat(before.required("portions").size()).isEqualTo(1);
            var original = before.required("portions").required(0).required("timeEntry");

            assertThat(setTimeZone(client, account, "America/St_Johns").statusCode()).isEqualTo(200);
            var page = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2010-11-13"));
            assertThat(page.required("next").required("through").asString()).isEqualTo("2010-11-06");
            var recurring = page.required("days").required(6);
            assertThat(recurring.required("date").asString()).isEqualTo("2010-11-07");
            assertThat(recurring.required("totalMicros").asLong()).isEqualTo(120_000_000L);
            var portions = recurring.required("portions");
            assertThat(portions.size()).isEqualTo(2);
            assertThat(portions.required(0).required("startAt").asString()).isEqualTo("2010-11-07T03:30:00Z");
            assertThat(portions.required(0).required("durationMicros").asLong()).isEqualTo(60_000_000L);
            assertThat(portions.required(1).required("endAt").asString()).isEqualTo("2010-11-07T02:31:00Z");
            assertThat(portions.required(1).required("durationMicros").asLong()).isEqualTo(60_000_000L);
            for (var portion : portions) {
                assertThat(portion.required("timeEntry").required("entryId")).isEqualTo(repeated);
                assertThat(portion.required("timeEntry")).isEqualTo(original);
            }
            var older = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2010-11-06"));
            assertThat(older.required("next").isNull()).isTrue();
            assertThat(older.required("days").required(0).required("totalMicros").asLong()).isEqualTo(3_600_000_000L);
            assertThat(older.required("days").required(0).required("portions").size()).isEqualTo(2);

            assertThat(setTimeZone(client, account, "Pacific/Apia").statusCode()).isEqualTo(200);
            seedEntry(database, accountId, "2011-12-30T09:59:00Z", "2011-12-30T10:01:00Z", "Skipped date");
            var skipped = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2011-12-31")).required("days");
            assertThat(skipped.required(0).required("totalMicros").asLong()).isEqualTo(60_000_000L);
            assertThat(skipped.required(1).required("date").asString()).isEqualTo("2011-12-30");
            assertThat(skipped.required(1).required("totalMicros").asLong()).isZero();
            assertThat(skipped.required(1).required("portions").isEmpty()).isTrue();
            assertThat(skipped.required(2).required("totalMicros").asLong()).isEqualTo(60_000_000L);

            assertThat(setTimeZone(client, account, "America/New_York").statusCode()).isEqualTo(200);
            seedEntry(database, accountId, "2025-03-09T06:30:00Z", "2025-03-09T07:30:00Z", "Continuous date");
            var daylight = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2025-03-09"))
                .required("days").required(0);
            assertThat(daylight.required("totalMicros").asLong()).isEqualTo(3_600_000_000L);
            assertThat(daylight.required("portions").size()).isEqualTo(1);
        }
    }

    @Test
    void addsAnOvernightEntryAndReplaysTheOriginalReceiptOnlyForItsAccount() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var account = readyAccount(client, "missed@example.com");
            var other = readyAccount(client, "missed-other@example.com");
            var actionId = UUID.randomUUID();
            var body = Map.of(
                "actionId", actionId,
                "timeZone", "Asia/Manila",
                "start", Map.of("localDateTime", "2020-04-08T23:30:01"),
                "end", Map.of("localDateTime", "2020-04-09T00:10:02"),
                "description", "Overnight work");

            var added = trackingJsonResponse(client.send(addEntry(account, body), HttpResponse.BodyHandlers.ofString()));
            var entryId = added.required("timeEntryId").asString();
            var replay = addEntry(account, Map.of("actionId", actionId, "timeZone", "America/New_York"));
            assertThat(trackingJsonResponse(client.send(replay, HttpResponse.BodyHandlers.ofString()))).isEqualTo(added);

            var foreign = trackingJsonResponse(client.send(addEntry(other, body), HttpResponse.BodyHandlers.ofString()));
            assertThat(foreign.required("timeEntryId").asString()).isNotEqualTo(entryId);
            assertProblem(trackingAccess(client, other, "/api/time-entries/" + entryId), 404, "not-found");

            var whole = trackingJsonResponse(trackingAccess(client, account, "/api/time-entries/" + entryId));
            assertThat(whole.required("startAt").asString()).isEqualTo("2020-04-08T15:30:01Z");
            assertThat(whole.required("endAt").asString()).isEqualTo("2020-04-08T16:10:02Z");
            assertThat(whole.required("description").asString()).isEqualTo("Overnight work");
            var days = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2020-04-09")).required("days");
            assertThat(days.get(0).required("totalMicros").asLong()).isEqualTo(602_000_000L);
            assertThat(days.get(1).required("totalMicros").asLong()).isEqualTo(1_799_000_000L);
        }
    }

    @Test
    void reportsSkippedAndRepeatedLocalTimesAndUsesTheSelectedOffset() throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var account = readyAccount(client, "missed-daylight@example.com");
            assertThat(setTimeZone(client, account, "America/New_York").statusCode()).isEqualTo(200);
            var wrongZone = client.send(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2021-11-07T01:10:00", "2021-11-07T01:20:00")), HttpResponse.BodyHandlers.ofString());
            assertProblem(wrongZone, 409, "time-zone-changed");
            assertThat(JSON.readTree(wrongZone.body()).required("currentTimeZone").asString()).isEqualTo("America/New_York");

            var invalid = client.send(addEntry(account, missedEntry(UUID.randomUUID(), "America/New_York",
                "2021-03-14T02:30:00", "2021-11-07T01:20:00")), HttpResponse.BodyHandlers.ofString());
            assertProblem(invalid, 422, "validation-failed");
            var errors = JSON.readTree(invalid.body()).required("errors");
            assertThat(errors.get(0).required("pointer").asString()).isEqualTo("/start");
            assertThat(errors.get(0).required("code").asString()).isEqualTo("skipped-local-time");
            assertThat(errors.get(1).required("pointer").asString()).isEqualTo("/end");
            assertThat(errors.get(1).required("offsetChoices")).isEqualTo(JSON.readTree("[\"-04:00\",\"-05:00\"]"));

            var chosen = addEntry(account, Map.of(
                "actionId", UUID.randomUUID(),
                "timeZone", "America/New_York",
                "start", Map.of("localDateTime", "2021-11-07T01:10:00", "offset", "-05:00"),
                "end", Map.of("localDateTime", "2021-11-07T01:20:00", "offset", "-05:00")));
            var added = trackingJsonResponse(client.send(chosen, HttpResponse.BodyHandlers.ofString()));
            var entry = trackingJsonResponse(trackingAccess(client, account,
                "/api/time-entries/" + added.required("timeEntryId").asString()));
            assertThat(entry.required("startAt").asString()).isEqualTo("2021-11-07T06:10:00Z");
            assertThat(entry.required("endAt").asString()).isEqualTo("2021-11-07T06:20:00Z");
            assertThat(entry.required("description").isNull()).isTrue();
        }
    }

    @Test
    void rejectsInvalidIntervalsWhileAllowingAdjacentEntries() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection()) {
            var email = "missed-interval@example.com";
            var account = readyAccount(client, email);
            var actionId = UUID.randomUUID();
            var reversed = client.send(addEntry(account, missedEntry(actionId, "Asia/Manila",
                "2020-08-07T01:20:00", "2020-08-07T01:10:00")), HttpResponse.BodyHandlers.ofString());
            assertProblem(reversed, 422, "validation-failed");
            assertThat(JSON.readTree(reversed.body()).required("errors").get(0).required("code").asString())
                .isEqualTo("end-not-after-start");
            var future = client.send(addEntry(account, missedEntry(actionId, "Asia/Manila",
                "2020-08-07T01:10:00", "2099-08-07T01:20:00")), HttpResponse.BodyHandlers.ofString());
            assertProblem(future, 422, "validation-failed");
            assertThat(JSON.readTree(future.body()).required("errors").get(0).required("code").asString())
                .isEqualTo("future-end");

            var accepted = trackingJsonResponse(client.send(addEntry(account, missedEntry(actionId, "Asia/Manila",
                "2020-08-07T01:10:00", "2020-08-07T01:20:00")), HttpResponse.BodyHandlers.ofString()));
            var overlap = client.send(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-08-07T01:15:00", "2020-08-07T01:25:00")), HttpResponse.BodyHandlers.ofString());
            assertProblem(overlap, 409, "time-entry-overlap");
            assertThat(JSON.readTree(overlap.body()).required("timeEntry").required("entryId"))
                .isEqualTo(accepted.required("timeEntryId"));
            trackingJsonResponse(client.send(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-08-07T01:20:00", "2020-08-07T01:30:00")), HttpResponse.BodyHandlers.ofString()));

            var timer = trackingJsonResponse(client.send(startTimer(account, actionId), HttpResponse.BodyHandlers.ofString()));
            // Backdate the Timer so a deterministic interval fits between its start and acceptance.
            var timerId = UUID.fromString(timer.required("timerId").asString());
            var timerStart = "2020-08-07T02:00:00Z";
            updateTracking(database, "UPDATE tracking.timer_run SET started_at = ? WHERE timer_id = ? AND account_id = ?",
                OffsetDateTime.parse(timerStart), timerId, accountId(database, email));
            trackingJsonResponse(client.send(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-08-07T09:00:00", "2020-08-07T10:00:00")), HttpResponse.BodyHandlers.ofString()));
            var runningConflict = client.send(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-08-07T10:00:00", "2020-08-07T10:00:01")), HttpResponse.BodyHandlers.ofString());
            assertProblem(runningConflict, 409, "running-timer-conflict");
            var running = JSON.readTree(runningConflict.body()).required("runningTimer");
            assertThat(running.required("timerId").asString()).isEqualTo(timerId.toString());
            assertThat(running.required("startedAt").asString()).isEqualTo(timerStart);
        }
    }

    @Test
    void rejectsAnAddInTheOldZoneWhenTheSavedZoneChangesWhileTheAddWaits() throws Exception {
        try (var client = HttpClient.newHttpClient();
             var gate = openDatabaseConnection();
             var observer = openDatabaseConnection()) {
            var email = "missed-zone-change@example.com";
            var account = readyAccount(client, email);
            var actionId = UUID.randomUUID();
            var id = accountId(observer, email);
            updateTracking(observer, "INSERT INTO tracking.account_lock (account_id) VALUES (?)", id);
            int gatePid = lockTrackingWrite(gate, id,
                "SELECT pg_backend_pid() FROM tracking.account_lock WHERE account_id = ? FOR UPDATE");
            var request = addEntry(account, missedEntry(actionId, "Asia/Manila",
                "2020-01-01T08:10:00", "2020-01-01T08:20:00"));
            var add = client.sendAsync(request, HttpResponse.BodyHandlers.ofString());
            waitForBlockedQuery(observer, gatePid, "SELECT account_id FROM tracking.account_lock%");
            assertThat(setTimeZone(client, account, "Etc/UTC").statusCode()).isEqualTo(200);
            gate.commit();

            var rejected = add.get(10, TimeUnit.SECONDS);
            assertProblem(rejected, 409, "time-zone-changed");
            assertThat(JSON.readTree(rejected.body()).required("currentTimeZone").asString()).isEqualTo("Etc/UTC");
            var accepted = trackingJsonResponse(client.send(addEntry(account, missedEntry(actionId, "Etc/UTC",
                "2020-01-01T08:10:00", "2020-01-01T08:20:00")), HttpResponse.BodyHandlers.ofString()));
            assertThat(trackingJsonResponse(client.send(request, HttpResponse.BodyHandlers.ofString())))
                .isEqualTo(accepted);
        }
    }

    @Test
    void serializesStartBehindAddAndStartsAfterTheAcceptedInterval() throws Exception {
        try (var client = HttpClient.newHttpClient();
             var gate = openDatabaseConnection();
             var observer = openDatabaseConnection()) {
            var email = "missed-before-start@example.com";
            var account = readyAccount(client, email);
            var id = accountId(observer, email);
            updateTracking(observer, "INSERT INTO tracking.account_lock (account_id) VALUES (?)", id);
            int gatePid = lockTrackingWrite(gate, id,
                "SELECT pg_backend_pid() FROM tracking.account_lock WHERE account_id = ? FOR UPDATE");
            var add = client.sendAsync(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-01-01T08:10:00", "2020-01-01T08:20:00")), HttpResponse.BodyHandlers.ofString());
            int addPid = waitForBlockedQuery(observer, gatePid, "SELECT account_id FROM tracking.account_lock%");
            var start = client.sendAsync(startTimer(account, UUID.randomUUID()), HttpResponse.BodyHandlers.ofString());
            waitForBlockedQuery(observer, addPid, "SELECT account_id FROM tracking.account_lock%");
            gate.commit();

            var added = trackingJsonResponse(add.get(10, TimeUnit.SECONDS));
            var started = trackingJsonResponse(start.get(10, TimeUnit.SECONDS));
            var entry = trackingJsonResponse(trackingAccess(client, account,
                "/api/time-entries/" + added.required("timeEntryId").asString()));
            assertThat(entry.required("endAt").asString()).isEqualTo("2020-01-01T00:20:00Z");
            assertThat(Instant.parse(started.required("startedAt").asString()))
                .isAfter(Instant.parse(entry.required("endAt").asString()));
            assertThat(trackingJsonResponse(trackingAccess(client, account, "/api/timers/current"))
                .required("runningTimer")).isEqualTo(started);
        }
    }

    @Test
    void serializesAddAgainstStopAndChecksTheIntervalAgainstTheCommittedEntry() throws Exception {
        try (var client = HttpClient.newHttpClient();
             var gate = openDatabaseConnection();
             var observer = openDatabaseConnection()) {
            var email = "missed-concurrent@example.com";
            var account = readyAccount(client, email);
            var timer = trackingJsonResponse(client.send(startTimer(account, UUID.randomUUID()), HttpResponse.BodyHandlers.ofString()));
            String timerId = timer.required("timerId").asString();
            var id = accountId(observer, email);
            updateTracking(observer, "UPDATE tracking.timer_run SET started_at = ? WHERE timer_id = ? AND account_id = ?",
                OffsetDateTime.parse("2020-01-01T00:00:00Z"), UUID.fromString(timerId), id);

            int gatePid = lockTrackingWrite(gate, id,
                "SELECT pg_backend_pid() FROM tracking.account_lock WHERE account_id = ? FOR UPDATE");
            var stop = client.sendAsync(stopTimer(account, timerId), HttpResponse.BodyHandlers.ofString());
            int stopPid = waitForBlockedQuery(observer, gatePid, "SELECT account_id FROM tracking.account_lock%");
            var add = client.sendAsync(addEntry(account, missedEntry(UUID.randomUUID(), "Asia/Manila",
                "2020-01-01T08:10:00", "2020-01-01T08:20:00")), HttpResponse.BodyHandlers.ofString());
            waitForBlockedQuery(observer, stopPid, "SELECT account_id FROM tracking.account_lock%");
            gate.commit();

            var stopped = trackingJsonResponse(stop.get(10, TimeUnit.SECONDS));
            var rejected = add.get(10, TimeUnit.SECONDS);
            assertProblem(rejected, 409, "time-entry-overlap");
            assertThat(JSON.readTree(rejected.body()).required("timeEntry").required("entryId"))
                .isEqualTo(stopped.required("timeEntryId"));
        }
    }

    @Test
    void rollsBackTheTimeEntryWhenSavingItsAddReceiptFails() throws Exception {
        try (var client = HttpClient.newHttpClient(); var database = openDatabaseConnection();
             var statement = database.createStatement()) {
            var account = readyAccount(client, "missed-rollback@example.com");
            var actionId = UUID.randomUUID();
            var submission = addEntry(account, missedEntry(actionId, "Asia/Manila",
                "2020-09-01T00:00:00", "2020-09-01T01:00:00"));
            statement.execute("""
                ALTER TABLE tracking.time_entry_add_receipt ADD CONSTRAINT reject_test_add_receipt
                CHECK (action_id <> '%s')
                """.formatted(actionId));
            try {
                assertThat(client.send(submission, HttpResponse.BodyHandlers.ofString()).statusCode()).isEqualTo(500);
                var history = trackingJsonResponse(trackingAccess(client, account, "/api/history?through=2020-09-01"));
                assertThat(history.required("days").get(0).required("totalMicros").asLong()).isZero();
            } finally {
                statement.execute("ALTER TABLE tracking.time_entry_add_receipt DROP CONSTRAINT reject_test_add_receipt");
            }
            var accepted = trackingJsonResponse(client.send(submission, HttpResponse.BodyHandlers.ofString()));
            assertThat(trackingJsonResponse(client.send(submission, HttpResponse.BodyHandlers.ofString())))
                .isEqualTo(accepted);
        }
    }

    private static Map<String, ?> missedEntry(UUID actionId, String timeZone, String start, String end) {
        return Map.of(
            "actionId", actionId,
            "timeZone", timeZone,
            "start", Map.of("localDateTime", start),
            "end", Map.of("localDateTime", end));
    }

    private HttpResponse<String> patchEntry(HttpClient client, Browser browser, String path, String etag, String body)
        throws Exception {
        return client.send(patchEntry(browser, path, etag, body), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest patchEntry(Browser browser, String path, String etag, String body) {
        var request = request(path).header("Cookie", browser.cookie()).header("X-CSRF-TOKEN", browser.csrf())
            .header("Content-Type", "application/json");
        if (etag != null) {
            request.header("If-Match", etag);
        }
        return request.method("PATCH", HttpRequest.BodyPublishers.ofString(body)).build();
    }

    private HttpResponse<String> deleteEntry(HttpClient client, Browser browser, String path, String etag) throws Exception {
        var request = request(path).header("Cookie", browser.cookie()).header("X-CSRF-TOKEN", browser.csrf());
        if (etag != null) {
            request.header("If-Match", etag);
        }
        return client.send(request.DELETE().build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest addEntry(Browser browser, Map<String, ?> body) {
        return post("/api/time-entries", browser, body);
    }

    private static UUID seedEntry(Connection database, UUID accountId, String start, String end, String description)
        throws SQLException {
        UUID entryId = UUID.randomUUID();
        updateTracking(database, "INSERT INTO tracking.account_lock (account_id) VALUES (?) ON CONFLICT DO NOTHING",
            accountId);
        updateTracking(database, """
            INSERT INTO tracking.time_entry (account_id, entry_id, start_at, end_at, description)
            VALUES (?, ?, ?, ?, ?)
            """, accountId, entryId, OffsetDateTime.parse(start), OffsetDateTime.parse(end), description);
        return entryId;
    }

    private static void updateTracking(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) {
                statement.setObject(index + 1, parameters[index]);
            }
            statement.executeUpdate();
        }
    }

    private static UUID accountId(Connection database, String email) throws SQLException {
        try (var lookup = database.prepareStatement("SELECT id FROM accounts.account WHERE email = ?")) {
            lookup.setString(1, email);
            try (var row = lookup.executeQuery()) {
                assertThat(row.next()).isTrue();
                return row.getObject(1, UUID.class);
            }
        }
    }

    private static long countTimeEntries(Connection database, UUID accountId) throws SQLException {
        return countAccountRecords(database, accountId, "SELECT count(*) FROM tracking.time_entry WHERE account_id = ?");
    }

    private static long countStartReceipts(Connection database, UUID accountId) throws SQLException {
        return countAccountRecords(database, accountId, "SELECT count(*) FROM tracking.timer_start_receipt WHERE account_id = ?");
    }

    private static long countAccountRecords(Connection database, UUID accountId, String sql) throws SQLException {
        try (var count = database.prepareStatement(sql)) {
            count.setObject(1, accountId);
            try (var row = count.executeQuery()) {
                row.next();
                return row.getLong(1);
            }
        }
    }

    private static int lockTrackingWrite(Connection gate, UUID accountId, String sql) throws SQLException {
        gate.setAutoCommit(false);
        try (var lock = gate.prepareStatement(sql)) {
            lock.setObject(1, accountId);
            try (var held = lock.executeQuery()) {
                assertThat(held.next()).isTrue();
                return held.getInt(1);
            }
        }
    }

    private static Instant databaseNow(Connection database) throws SQLException {
        try (var statement = database.createStatement();
             var row = statement.executeQuery("SELECT clock_timestamp()")) {
            row.next();
            return row.getTimestamp(1).toInstant();
        }
    }

    private Browser readyAccount(HttpClient client, String email) throws Exception {
        var account = signUp(client, email);
        assertThat(setTimeZone(client, account, "Asia/Manila").statusCode()).isEqualTo(200);
        return account;
    }

    private HttpRequest startTimer(Browser browser, UUID actionId) {
        return post("/api/timers/start", browser, Map.of("actionId", actionId.toString()));
    }

    private HttpRequest stopTimer(Browser browser, String timerId) {
        return request("/api/timers/" + timerId + "/stop")
            .header("Cookie", browser.cookie())
            .header("X-CSRF-TOKEN", browser.csrf())
            .POST(HttpRequest.BodyPublishers.noBody())
            .build();
    }

    private static JsonNode trackingJsonResponse(HttpResponse<String> response) {
        assertThat(response.statusCode()).withFailMessage(response.body()).isEqualTo(200);
        assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
        return JSON.readTree(response.body());
    }

    private Browser csrf(HttpClient client, String cookie) throws Exception {
        var builder = request("/api/csrf");
        if (cookie != null) {
            builder.header("Cookie", cookie);
        }
        var response = client.send(builder.GET().build(), HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        String sessionCookie = response.headers().firstValue("Set-Cookie").map(value -> value.split(";", 2)[0])
            .orElse(cookie);
        assertThat(sessionCookie).startsWith("__Host-tandaan-session=");
        return new Browser(sessionCookie, JSON.readTree(response.body()).path("token").asString());
    }

    private static Connection openDatabaseConnection() throws SQLException {
        return DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
    }

    private static int lockFailedSignIn(Connection gate, String email) throws SQLException {
        gate.setAutoCommit(false);
        try (var lock = gate.prepareStatement("""
            SELECT pg_backend_pid() FROM accounts.sign_in_attempt
            WHERE subject = sha256(convert_to(?, 'UTF8'))
            FOR UPDATE
            """)) {
            lock.setString(1, email);
            try (var held = lock.executeQuery()) {
                assertThat(held.next()).isTrue();
                return held.getInt(1);
            }
        }
    }

    private static int waitForBlockedQuery(Connection observer, int blockerPid, String query) {
        return await().alias(query + " blocked by PostgreSQL backend " + blockerPid)
            .atMost(Duration.ofSeconds(8))
            .until(() -> {
                try (var statement = observer.prepareStatement("""
                    SELECT pid FROM pg_stat_activity
                    WHERE query LIKE ? AND ? = ANY(pg_blocking_pids(pid))
                    """)) {
                    statement.setString(1, query);
                    statement.setInt(2, blockerPid);
                    try (var result = statement.executeQuery()) {
                        return result.next() ? result.getInt(1) : 0;
                    }
                }
            }, pid -> pid != 0);
    }

    private HttpResponse<String> requestEmail(HttpClient client, Browser browser, String email) throws Exception {
        return client.send(post("/api/auth/verification/request", browser, Map.of("email", email)),
            HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> requestReset(HttpClient client, Browser browser, String email) throws Exception {
        return client.send(post("/api/auth/password-reset/request", browser, Map.of("email", email)),
            HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest resetCompletion(Browser browser, String token, String password) {
        return post("/api/auth/password-reset/complete", browser, Map.of("token", token, "password", password));
    }

    private HttpResponse<String> redeemReset(HttpClient client, Browser browser, String token, String password) throws Exception {
        return client.send(resetCompletion(browser, token, password), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> signIn(HttpClient client, Browser browser, String email, String password) throws Exception {
        return client.send(post("/api/auth/sign-in", browser, Map.of("email", email, "password", password)),
            HttpResponse.BodyHandlers.ofString());
    }

    private static void assertProblem(HttpResponse<String> response, int status, String type) {
        assertThat(response.statusCode()).isEqualTo(status);
        assertThat(response.headers().firstValue("Content-Type")).hasValueSatisfying(
            value -> assertThat(value).startsWith("application/problem+json"));
        assertThat(response.headers().firstValue("Cache-Control")).contains("no-store");
        assertThat(JSON.readTree(response.body()).path("type").asString()).isEqualTo("/api/problems/" + type);
    }

    private HttpRequest completion(Browser browser, String token, String password) {
        return post("/api/auth/verification/complete", browser, Map.of("token", token, "password", password));
    }

    private HttpResponse<String> complete(HttpClient client, Browser browser, String token, String password) throws Exception {
        return client.send(completion(browser, token, password), HttpResponse.BodyHandlers.ofString());
    }

    private Browser signUp(HttpClient client, String email) throws Exception {
        var browser = csrf(client, null);
        assertThat(requestEmail(client, browser, email).statusCode()).isEqualTo(202);
        var response = complete(client, browser, token(waitForLink(client, email, 1)), "This paper plane has a blue wing");
        assertSetup(response, email);
        return csrf(client, sessionCookie(response));
    }

    private HttpResponse<String> readSession(HttpClient client, String cookie) throws Exception {
        return client.send(request("/api/session").header("Cookie", cookie).build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> setTimeZone(HttpClient client, Browser browser, String zone) throws Exception {
        var update = request("/api/account/time-zone")
            .header("Cookie", browser.cookie())
            .header("X-CSRF-TOKEN", browser.csrf())
            .header("Content-Type", "application/json")
            .PUT(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(Map.of("timeZone", zone))))
            .build();
        return client.send(update, HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> trackingAccess(HttpClient client, Browser browser, String path) throws Exception {
        var read = request(path).header("Cookie", browser.cookie()).GET().build();
        return client.send(read, HttpResponse.BodyHandlers.ofString());
    }

    private void assertSignedOut(HttpClient client, String cookie) throws Exception {
        assertThat(readSession(client, cookie).body()).isEqualTo("{\"state\":\"signedOut\"}");
    }

    private static void assertSetup(HttpResponse<String> response, String email) {
        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(JSON.readTree(response.body())).isEqualTo(
            JSON.createObjectNode().put("state", "setupRequired").put("email", email).putNull("timeZone"));
    }

    private static String sessionCookie(HttpResponse<String> response) {
        return response.headers().firstValue("Set-Cookie").orElseThrow().split(";", 2)[0];
    }

    private static String token(String link) {
        return URI.create(link).getFragment();
    }

    private HttpRequest post(String path, Browser browser, Map<String, ?> body) {
        return request(path)
            .header("Cookie", browser.cookie())
            .header("X-CSRF-TOKEN", browser.csrf())
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)))
            .build();
    }

    private static void assertSameNeutralResponse(HttpResponse<String> first, HttpResponse<String> second) {
        assertThat(first.statusCode()).isEqualTo(202);
        assertThat(second.statusCode()).isEqualTo(202);
        assertThat(second.body()).isEqualTo(first.body());
        assertThat(first.headers().firstValue("Cache-Control")).contains("no-store");
    }

    private static String waitForLink(HttpClient client, String email, int messageCount) throws Exception {
        return waitForLink(client, email, messageCount, "/verify-email#");
    }

    private static String waitForLink(HttpClient client, String email, int messageCount, String path) throws Exception {
        await().atMost(Duration.ofSeconds(8)).untilAsserted(() ->
            assertThat(messages(client, email)).hasSize(messageCount));
        var message = messages(client, email).getFirst();
        var body = mailpit(client, "/api/v1/message/" + message.path("ID").asString());
        assertThat(body.path("To").get(0).path("Address").asString()).isEqualTo(email);
        return body.path("Text").asString().lines()
            .filter(line -> line.startsWith("https://localhost:8443" + path))
            .findFirst().orElseThrow();
    }

    private static List<JsonNode> messages(HttpClient client, String email) throws Exception {
        String query = URLEncoder.encode("to:\"" + email + "\"", StandardCharsets.UTF_8);
        var messages = mailpit(client, "/api/v1/search?query=" + query).path("messages");
        var results = new ArrayList<JsonNode>();
        messages.forEach(results::add);
        return results;
    }

    private static JsonNode mailpit(HttpClient client, String path) throws Exception {
        var uri = URI.create("http://" + mailpit.getHost() + ":" + mailpit.getMappedPort(8025) + path);
        var response = client.send(HttpRequest.newBuilder(uri).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        return JSON.readTree(response.body());
    }

    private record Browser(String cookie, String csrf) {}

    @TestConfiguration(proxyBeanMethods = false)
    static class ClockConfiguration {
        @Bean
        @Primary
        Clock testClock() {
            return CLOCK;
        }
    }

    private static final class TestClock extends Clock {
        private volatile Instant now = Instant.parse("2026-01-01T13:00:00Z");

        void advance(Duration by) {
            now = now.plus(by);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(now, zone);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
