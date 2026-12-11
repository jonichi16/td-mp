package app.tandaan.accounts.internal.persistence;

import app.tandaan.accounts.internal.application.Secrets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collections;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class EmailRequestLimits {
    private static final int EMAIL_ADDRESS = 1;
    private static final int VERIFICATION_IP = 2;
    private static final int PASSWORD_RESET_IP = 3;
    private static final Duration ADDRESS_WINDOW = Duration.ofHours(1);
    private static final Duration ADDRESS_COOLDOWN = Duration.ofSeconds(60);
    private static final int EMAILS_PER_HOUR = 5;

    private final JdbcClient jdbc;
    private final IpAllowance verificationIp;
    private final IpAllowance passwordResetIp;

    EmailRequestLimits(JdbcClient jdbc,
                       @Value("${tandaan.accounts.email-ip-window}") Duration verificationIpWindow,
                       @Value("${tandaan.accounts.email-ip-max-requests}") int maxVerificationIpRequests,
                       @Value("${tandaan.accounts.password-reset-ip-window}") Duration passwordResetIpWindow,
                       @Value("${tandaan.accounts.password-reset-ip-max-requests}") int maxPasswordResetIpRequests) {
        this.jdbc = jdbc;
        this.verificationIp = new IpAllowance(verificationIpWindow, maxVerificationIpRequests);
        this.passwordResetIp = new IpAllowance(passwordResetIpWindow, maxPasswordResetIpRequests);
    }

    public boolean allowVerificationIp(String ip, Instant now) {
        lock(VERIFICATION_IP, ip);
        return reserve(VERIFICATION_IP, ip, now, verificationIp.window(), Duration.ZERO, verificationIp.maxRequests());
    }

    public boolean allowPasswordResetIp(String ip, Instant now) {
        lock(PASSWORD_RESET_IP, ip);
        return reserve(PASSWORD_RESET_IP, ip, now, passwordResetIp.window(), Duration.ZERO, passwordResetIp.maxRequests());
    }

    public boolean canSendToAddress(String key, Instant now) {
        return isAllowed(EMAIL_ADDRESS, Secrets.digest(key), now, ADDRESS_WINDOW, ADDRESS_COOLDOWN, EMAILS_PER_HOUR);
    }

    public void recordAddressEmail(String key, Instant now) {
        record(EMAIL_ADDRESS, Secrets.digest(key), now);
    }

    public void lockAddress(String key) {
        lock(EMAIL_ADDRESS, key);
    }

    private void lock(int scope, String subject) {
        // A transaction-scoped lock also serializes the first request for a key.
        jdbc.sql("SELECT pg_advisory_xact_lock(:scope, hashtext(:subject))")
            .param("scope", scope)
            .param("subject", subject)
            .query((result, row) -> true)
            .single();
    }

    private boolean reserve(int scope, String subject, Instant now, Duration window, Duration cooldown, int limit) {
        byte[] digest = Secrets.digest(subject);
        if (!isAllowed(scope, digest, now, window, cooldown, limit)) {
            return false;
        }
        record(scope, digest, now);
        return true;
    }

    private boolean isAllowed(int scope, byte[] digest, Instant now, Duration window, Duration cooldown, int limit) {
        return jdbc.sql("""
            SELECT count(*) < :limit
                AND (NOT :hasCooldown OR count(*) FILTER (WHERE requested_at > :cooldown) = 0)
            FROM accounts.email_request
            WHERE scope = :scope AND subject = :subject AND requested_at > :window
            """)
            .param("scope", scope)
            .param("subject", digest)
            .param("window", now.minus(window).atOffset(ZoneOffset.UTC))
            .param("cooldown", now.minus(cooldown).atOffset(ZoneOffset.UTC))
            .param("hasCooldown", !cooldown.isZero())
            .param("limit", limit)
            .query(Boolean.class)
            .single();
    }

    private void record(int scope, byte[] digest, Instant now) {
        jdbc.sql("""
            INSERT INTO accounts.email_request (scope, subject, requested_at)
            VALUES (:scope, :subject, :now)
            """)
            .param("scope", scope)
            .param("subject", digest)
            .param("now", now.atOffset(ZoneOffset.UTC))
            .update();
    }

    public void purgeExpired(Instant now) {
        Duration retention = Collections.max(List.of(ADDRESS_WINDOW, verificationIp.window(), passwordResetIp.window()));
        jdbc.sql("DELETE FROM accounts.email_request WHERE requested_at <= :oldest")
            .param("oldest", now.minus(retention).atOffset(ZoneOffset.UTC))
            .update();
    }

    private record IpAllowance(Duration window, int maxRequests) {
        private IpAllowance {
            if (maxRequests < 1 || window.isNegative() || window.isZero()) {
                throw new IllegalArgumentException("Account email IP limits must be positive");
            }
        }
    }
}
