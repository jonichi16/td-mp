package app.tandaan.accounts.internal.persistence;

import app.tandaan.accounts.internal.application.Secrets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class EmailRequestLimits {
    private static final int EMAIL_ADDRESS = 1;
    private static final int VERIFICATION_IP = 2;
    private static final Duration ADDRESS_WINDOW = Duration.ofHours(1);
    private static final Duration ADDRESS_COOLDOWN = Duration.ofSeconds(60);
    private static final int EMAILS_PER_HOUR = 5;

    private final JdbcClient jdbc;
    private final Duration ipWindow;
    private final int maxIpRequests;

    EmailRequestLimits(JdbcClient jdbc,
                       @Value("${tandaan.accounts.email-ip-window}") Duration ipWindow,
                       @Value("${tandaan.accounts.email-ip-max-requests}") int maxIpRequests) {
        if (maxIpRequests < 1 || ipWindow.isNegative() || ipWindow.isZero()) {
            throw new IllegalArgumentException("Account email IP limits must be positive");
        }
        this.jdbc = jdbc;
        this.ipWindow = ipWindow;
        this.maxIpRequests = maxIpRequests;
    }

    public boolean allowVerificationIp(String ip, Instant now) {
        lock(VERIFICATION_IP, ip);
        return reserve(VERIFICATION_IP, ip, now, ipWindow, Duration.ZERO, maxIpRequests);
    }

    public boolean allowAddress(String key, Instant now) {
        lockAddress(key);
        return reserve(EMAIL_ADDRESS, key, now, ADDRESS_WINDOW, ADDRESS_COOLDOWN, EMAILS_PER_HOUR);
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
        boolean allowed = jdbc.sql("""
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
        if (allowed) {
            jdbc.sql("""
                INSERT INTO accounts.email_request (scope, subject, requested_at)
                VALUES (:scope, :subject, :now)
                """)
                .param("scope", scope)
                .param("subject", digest)
                .param("now", now.atOffset(ZoneOffset.UTC))
                .update();
        }
        return allowed;
    }

    public void purgeExpired(Instant now) {
        Duration retention = ipWindow.compareTo(ADDRESS_WINDOW) > 0 ? ipWindow : ADDRESS_WINDOW;
        jdbc.sql("DELETE FROM accounts.email_request WHERE requested_at <= :oldest")
            .param("oldest", now.minus(retention).atOffset(ZoneOffset.UTC))
            .update();
    }
}
