package app.tandaan.accounts.internal.persistence;

import app.tandaan.accounts.internal.application.EmailAddress;
import app.tandaan.accounts.internal.application.Secrets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class VerificationLinks {
    private final JdbcClient jdbc;

    VerificationLinks(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<EmailAddress> issue(EmailAddress email, String token, Instant expiresAt, boolean canSend) {
        return jdbc.sql("""
            INSERT INTO accounts.verification_link (digest, email, email_key, expires_at)
            SELECT :digest, :email, :key, :expiresAt
            WHERE :canSend AND NOT EXISTS (SELECT 1 FROM accounts.account WHERE email_key = :key)
            RETURNING email
            """)
            .param("digest", Secrets.digest(token))
            .param("email", email.value())
            .param("key", email.key())
            .param("expiresAt", expiresAt.atOffset(ZoneOffset.UTC))
            .param("canSend", canSend)
            .query((result, row) -> new EmailAddress(result.getString("email")))
            .optional();
    }

    public Optional<VerificationLink> findUnexpired(byte[] digest, Instant now) {
        return jdbc.sql("""
            SELECT email, invalidated
            FROM accounts.verification_link
            WHERE digest = :digest AND expires_at > :now
            """)
            .param("digest", digest)
            .param("now", now.atOffset(ZoneOffset.UTC))
            .query((result, row) -> new VerificationLink(
                new EmailAddress(result.getString("email")), result.getBoolean("invalidated")))
            .optional();
    }

    public void invalidateForEmail(String key) {
        jdbc.sql("UPDATE accounts.verification_link SET invalidated = true WHERE email_key = :key")
            .param("key", key)
            .update();
    }

    public void purgeExpired(Instant now) {
        jdbc.sql("DELETE FROM accounts.verification_link WHERE expires_at <= :now")
            .param("now", now.atOffset(ZoneOffset.UTC))
            .update();
    }

    public record VerificationLink(EmailAddress email, boolean invalidated) {}
}
