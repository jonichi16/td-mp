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

    private final JdbcClient jdbc;
    private final Allowance address;
    private final Allowance verificationIp;
    private final Allowance passwordResetIp;

    EmailRequestLimits(JdbcClient jdbc,
                       @Value("${tandaan.accounts.email-address-window}") Duration addressWindow,
                       @Value("${tandaan.accounts.email-address-cooldown}") Duration addressCooldown,
                       @Value("${tandaan.accounts.email-address-max-requests}") int maxAddressRequests,
                       @Value("${tandaan.accounts.email-ip-window}") Duration verificationIpWindow,
                       @Value("${tandaan.accounts.email-ip-max-requests}") int maxVerificationIpRequests,
                       @Value("${tandaan.accounts.password-reset-ip-window}") Duration passwordResetIpWindow,
                       @Value("${tandaan.accounts.password-reset-ip-max-requests}") int maxPasswordResetIpRequests) {
        this.jdbc = jdbc;
        this.address = new Allowance(addressWindow, addressCooldown, maxAddressRequests);
        this.verificationIp = new Allowance(verificationIpWindow, Duration.ZERO, maxVerificationIpRequests);
        this.passwordResetIp = new Allowance(passwordResetIpWindow, Duration.ZERO, maxPasswordResetIpRequests);
    }

    public boolean allowVerificationIp(String ip, Instant now) {
        lock(VERIFICATION_IP, ip);
        return reserve(VERIFICATION_IP, ip, now, verificationIp);
    }

    public boolean allowPasswordResetIp(String ip, Instant now) {
        lock(PASSWORD_RESET_IP, ip);
        return reserve(PASSWORD_RESET_IP, ip, now, passwordResetIp);
    }

    public boolean canSendToAddress(String key, Instant now) {
        return isAllowed(EMAIL_ADDRESS, Secrets.digest(key), now, address);
    }

    public void recordAddressEmail(String key, Instant now, boolean issued) {
        record(EMAIL_ADDRESS, Secrets.digest(key), now, issued);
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

    private boolean reserve(int scope, String subject, Instant now, Allowance allowance) {
        byte[] digest = Secrets.digest(subject);
        if (!isAllowed(scope, digest, now, allowance)) {
            return false;
        }
        record(scope, digest, now, true);
        return true;
    }

    private boolean isAllowed(int scope, byte[] digest, Instant now, Allowance allowance) {
        return jdbc.sql("""
            SELECT count(*) FILTER (WHERE requested_at > :window) < :limit
                AND (NOT :hasCooldown OR count(*) FILTER (WHERE requested_at > :cooldown) = 0)
            FROM accounts.email_request
            WHERE scope = :scope AND subject = :subject AND requested_at > LEAST(:window, :cooldown)
            """)
            .param("scope", scope)
            .param("subject", digest)
            .param("window", now.minus(allowance.window()).atOffset(ZoneOffset.UTC))
            .param("cooldown", now.minus(allowance.cooldown()).atOffset(ZoneOffset.UTC))
            .param("hasCooldown", !allowance.cooldown().isZero())
            .param("limit", allowance.maxRequests())
            .query(Boolean.class)
            .single();
    }

    private void record(int scope, byte[] digest, Instant now, boolean shouldRecord) {
        jdbc.sql("""
            INSERT INTO accounts.email_request (scope, subject, requested_at)
            SELECT :scope, :subject, :now WHERE :shouldRecord
            """)
            .param("scope", scope)
            .param("subject", digest)
            .param("now", now.atOffset(ZoneOffset.UTC))
            .param("shouldRecord", shouldRecord)
            .update();
    }

    public void purgeExpired(Instant now) {
        Duration retention = Collections.max(List.of(
            address.window(), address.cooldown(), verificationIp.window(), passwordResetIp.window()));
        jdbc.sql("DELETE FROM accounts.email_request WHERE requested_at <= :oldest")
            .param("oldest", now.minus(retention).atOffset(ZoneOffset.UTC))
            .update();
    }

    private record Allowance(Duration window, Duration cooldown, int maxRequests) {
        private Allowance {
            if (maxRequests < 1 || window.isNegative() || window.isZero() || cooldown.isNegative()) {
                throw new IllegalArgumentException("Email request windows and maxima must be positive and cooldowns nonnegative");
            }
        }
    }
}
