package app.tandaan.accounts.internal.persistence;

import app.tandaan.accounts.internal.application.EmailAddress;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class Accounts {
    private final JdbcClient jdbc;

    Accounts(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<UUID> create(EmailAddress email, String passwordHash) {
        return jdbc.sql("""
            INSERT INTO accounts.account (id, email, email_key, password_hash)
            VALUES (:id, :email, :key, :passwordHash)
            ON CONFLICT (email_key) DO NOTHING
            RETURNING id
            """)
            .param("id", UUID.randomUUID())
            .param("email", email.value())
            .param("key", email.key())
            .param("passwordHash", passwordHash)
            .query(UUID.class)
            .optional();
    }

    public Credentials lockCredentials(String emailKey) {
        return jdbc.sql("""
            SELECT id, email, password_hash, time_zone
            FROM accounts.account WHERE email_key = :emailKey FOR SHARE
            """)
            .param("emailKey", emailKey)
            .query((result, row) -> new Credentials(result.getObject("id", UUID.class),
                result.getString("email"), result.getString("password_hash"), result.getString("time_zone")))
            .optional()
            .orElse(null);
    }

    public Optional<String> lockTimeZone(UUID accountId) {
        return jdbc.sql("SELECT time_zone FROM accounts.account WHERE id = :accountId FOR SHARE")
            .param("accountId", accountId)
            .query(String.class)
            .optional();
    }

    public void updateTimeZone(UUID accountId, String timeZone) {
        jdbc.sql("UPDATE accounts.account SET time_zone = :timeZone WHERE id = :accountId")
            .param("accountId", accountId)
            .param("timeZone", timeZone)
            .update();
    }

    public void replacePassword(UUID accountId, String passwordHash) {
        // This write lock conflicts with the shared credential lock sign-in holds until session creation commits.
        jdbc.sql("UPDATE accounts.account SET password_hash = :passwordHash WHERE id = :accountId")
            .param("accountId", accountId)
            .param("passwordHash", passwordHash)
            .update();
    }

    public record Credentials(UUID id, String email, String passwordHash, String timeZone) {}
}
