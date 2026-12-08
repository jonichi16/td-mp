package app.tandaan.accounts.internal.persistence;

import app.tandaan.accounts.internal.application.Secrets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
public class SignInLimits {
    // Advisory lock scopes are distinct from those used for email delivery.
    private static final int IP = 3;
    private static final int EMAIL = 4;

    private final JdbcClient jdbc;
    private final Clock clock;
    private final Duration ipWindow;
    private final int ipMaximum;
    private final Duration failureWindow;
    private final int failureMaximum;

    SignInLimits(JdbcClient jdbc, Clock clock,
                 @Value("${tandaan.accounts.sign-in-ip-window}") Duration ipWindow,
                 @Value("${tandaan.accounts.sign-in-ip-max-requests}") int ipMaximum,
                 @Value("${tandaan.accounts.sign-in-failure-window}") Duration failureWindow,
                 @Value("${tandaan.accounts.sign-in-max-failures}") int failureMaximum) {
        if (ipMaximum < 1 || ipWindow.isNegative() || ipWindow.isZero()
                || failureMaximum < 1 || failureWindow.isNegative() || failureWindow.isZero()) {
            throw new IllegalArgumentException("Sign-in limits must be positive");
        }
        this.jdbc = jdbc;
        this.clock = clock;
        this.ipWindow = ipWindow;
        this.ipMaximum = ipMaximum;
        this.failureWindow = failureWindow;
        this.failureMaximum = failureMaximum;
    }

    @Transactional
    public boolean reserveIpAttempt(String ip) {
        lock(IP, ip);
        Instant now = clock.instant();
        byte[] subject = Secrets.digest(ip);
        if (!belowLimit(IP, subject, now.minus(ipWindow), ipMaximum)) {
            return false;
        }
        record(IP, subject, now);
        return true;
    }

    public boolean allowCredentialCheck(String emailKey) {
        lock(EMAIL, emailKey);
        return belowLimit(EMAIL, Secrets.digest(emailKey), clock.instant().minus(failureWindow), failureMaximum);
    }

    public void recordFailure(String emailKey) {
        record(EMAIL, Secrets.digest(emailKey), clock.instant());
    }

    public void clearFailures(String emailKey) {
        jdbc.sql("DELETE FROM accounts.sign_in_attempt WHERE scope = :scope AND subject = :subject")
            .param("scope", EMAIL)
            .param("subject", Secrets.digest(emailKey))
            .update();
    }

    public void purgeExpired(Instant now) {
        jdbc.sql("""
            DELETE FROM accounts.sign_in_attempt
            WHERE (scope = :ip AND attempted_at <= :ipCutoff)
               OR (scope = :email AND attempted_at <= :failureCutoff)
            """)
            .param("ip", IP)
            .param("email", EMAIL)
            .param("ipCutoff", now.minus(ipWindow).atOffset(ZoneOffset.UTC))
            .param("failureCutoff", now.minus(failureWindow).atOffset(ZoneOffset.UTC))
            .update();
    }

    private void lock(int scope, String subject) {
        jdbc.sql("SELECT pg_advisory_xact_lock(:scope, hashtext(:subject))")
            .param("scope", scope)
            .param("subject", subject)
            .query((result, row) -> true)
            .single();
    }

    private boolean belowLimit(int scope, byte[] subject, Instant cutoff, int maximum) {
        return jdbc.sql("""
            SELECT count(*) < :maximum FROM accounts.sign_in_attempt
            WHERE scope = :scope AND subject = :subject AND attempted_at > :cutoff
            """)
            .param("scope", scope)
            .param("subject", subject)
            .param("cutoff", cutoff.atOffset(ZoneOffset.UTC))
            .param("maximum", maximum)
            .query(Boolean.class)
            .single();
    }

    private void record(int scope, byte[] subject, Instant now) {
        jdbc.sql("INSERT INTO accounts.sign_in_attempt (scope, subject, attempted_at) VALUES (:scope, :subject, :now)")
            .param("scope", scope)
            .param("subject", subject)
            .param("now", now.atOffset(ZoneOffset.UTC))
            .update();
    }
}
