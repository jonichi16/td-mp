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
}
