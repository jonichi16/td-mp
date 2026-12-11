package app.tandaan.accounts.internal.persistence;

import app.tandaan.accounts.internal.application.EmailAddress;
import app.tandaan.accounts.internal.application.Secrets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class PasswordResetLinks {
    private final JdbcClient jdbc;

    PasswordResetLinks(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<EmailAddress> issue(String emailKey, String token, Instant expiresAt, boolean canSend) {
        return jdbc.sql("""
            WITH target AS (
                SELECT id, email FROM accounts.account WHERE email_key = :emailKey AND :canSend
            ), issued AS (
                INSERT INTO accounts.password_reset_link (digest, account_id, expires_at)
                SELECT :digest, id, :expiresAt FROM target
                RETURNING account_id
            )
            SELECT target.email FROM target JOIN issued ON target.id = issued.account_id
            """)
            .param("emailKey", emailKey)
            .param("digest", Secrets.digest(token))
            .param("expiresAt", expiresAt.atOffset(ZoneOffset.UTC))
            .param("canSend", canSend)
            .query((result, row) -> new EmailAddress(result.getString("email")))
            .optional();
    }

    public Optional<ResetLink> findUnexpired(byte[] digest, Instant now) {
        return jdbc.sql("""
            SELECT link.account_id, account.email
            FROM accounts.password_reset_link link
            JOIN accounts.account account ON account.id = link.account_id
            WHERE link.digest = :digest AND link.expires_at > :now
            """)
            .param("digest", digest)
            .param("now", now.atOffset(ZoneOffset.UTC))
            .query((result, row) -> new ResetLink(
                result.getObject("account_id", UUID.class), new EmailAddress(result.getString("email"))))
            .optional();
    }

    public void deleteForAccount(UUID accountId) {
        jdbc.sql("DELETE FROM accounts.password_reset_link WHERE account_id = :accountId")
            .param("accountId", accountId)
            .update();
    }

    public void purgeExpired(Instant now) {
        jdbc.sql("DELETE FROM accounts.password_reset_link WHERE expires_at <= :now")
            .param("now", now.atOffset(ZoneOffset.UTC))
            .update();
    }

    public record ResetLink(UUID accountId, EmailAddress email) {}
}
