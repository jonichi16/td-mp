package app.tandaan.tracking.internal.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class TimeEntryRecords {
    private final JdbcClient jdbc;

    TimeEntryRecords(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<StoredEntry> find(UUID accountId, UUID entryId) {
        return jdbc.sql("""
            SELECT entry_id, start_at, end_at, description, version
            FROM tracking.time_entry
            WHERE account_id = :accountId AND entry_id = :entryId
            """)
            .param("accountId", accountId)
            .param("entryId", entryId)
            .query((row, index) -> entry(row))
            .optional();
    }

    private static StoredEntry entry(ResultSet row) throws SQLException {
        return new StoredEntry(
            row.getObject("entry_id", UUID.class),
            row.getObject("start_at", OffsetDateTime.class).toInstant(),
            row.getObject("end_at", OffsetDateTime.class).toInstant(),
            row.getString("description"),
            row.getLong("version"));
    }

    public record StoredEntry(UUID entryId, Instant startAt, Instant endAt, String description, long version) {}
}
