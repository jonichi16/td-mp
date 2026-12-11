package app.tandaan.tracking.internal.persistence;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class TrackingWrites {
    private final JdbcClient jdbc;

    TrackingWrites(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void lockAccount(UUID accountId) {
        jdbc.sql("""
            INSERT INTO tracking.account_lock (account_id) VALUES (:accountId)
            ON CONFLICT DO NOTHING
            """)
            .param("accountId", accountId)
            .update();
        jdbc.sql("SELECT account_id FROM tracking.account_lock WHERE account_id = :accountId FOR UPDATE")
            .param("accountId", accountId)
            .query(UUID.class)
            .single();
    }

    public Instant acceptanceTime() {
        return jdbc.sql("SELECT clock_timestamp()").query(OffsetDateTime.class).single().toInstant();
    }
}
