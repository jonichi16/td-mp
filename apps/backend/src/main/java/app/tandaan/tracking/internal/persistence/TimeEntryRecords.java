package app.tandaan.tracking.internal.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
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

    public StoredEntry update(UUID accountId, UUID entryId, Instant startAt, Instant endAt, String description) {
        return jdbc.sql("""
            UPDATE tracking.time_entry
            SET start_at = :startAt, end_at = :endAt, description = :description, version = version + 1
            WHERE account_id = :accountId AND entry_id = :entryId
            RETURNING entry_id, start_at, end_at, description, version
            """)
            .param("accountId", accountId)
            .param("entryId", entryId)
            .param("startAt", startAt.atOffset(ZoneOffset.UTC))
            .param("endAt", endAt.atOffset(ZoneOffset.UTC))
            .param("description", description)
            .query((row, index) -> entry(row))
            .single();
    }

    public void delete(UUID accountId, UUID entryId) {
        jdbc.sql("""
            DELETE FROM tracking.time_entry
            WHERE account_id = :accountId AND entry_id = :entryId
            """)
            .param("accountId", accountId)
            .param("entryId", entryId)
            .update();
    }

    public boolean hasEntryEndingAfter(UUID accountId, Instant time) {
        return jdbc.sql("""
            SELECT EXISTS (SELECT 1 FROM tracking.time_entry WHERE account_id = :accountId AND end_at > :time)
            """)
            .param("accountId", accountId)
            .param("time", time.atOffset(ZoneOffset.UTC))
            .query(Boolean.class)
            .single();
    }

    public Optional<StoredEntry> findOverlap(UUID accountId, Instant startAt, Instant endAt, UUID excludedEntry) {
        return jdbc.sql("""
            SELECT entry_id, start_at, end_at, description, version
            FROM tracking.time_entry
            WHERE account_id = :accountId
                AND entry_id IS DISTINCT FROM :excludedEntry
                AND tstzrange(start_at, end_at, '[)') && tstzrange(:startAt, :endAt, '[)')
            ORDER BY start_at
            LIMIT 1
            """)
            .param("accountId", accountId)
            .param("excludedEntry", excludedEntry)
            .param("startAt", startAt.atOffset(ZoneOffset.UTC))
            .param("endAt", endAt.atOffset(ZoneOffset.UTC))
            .query((row, index) -> entry(row))
            .optional();
    }

    public void insert(UUID accountId, UUID entryId, Instant startAt, Instant endAt, String description) {
        jdbc.sql("""
            INSERT INTO tracking.time_entry (account_id, entry_id, start_at, end_at, description)
            VALUES (:accountId, :entryId, :startAt, :endAt, :description)
            """)
            .param("accountId", accountId)
            .param("entryId", entryId)
            .param("startAt", startAt.atOffset(ZoneOffset.UTC))
            .param("endAt", endAt.atOffset(ZoneOffset.UTC))
            .param("description", description)
            .update();
    }

    public Optional<UUID> findAddReceipt(UUID accountId, UUID actionId) {
        return jdbc.sql("""
            SELECT time_entry_id FROM tracking.time_entry_add_receipt
            WHERE account_id = :accountId AND action_id = :actionId
            """)
            .param("accountId", accountId)
            .param("actionId", actionId)
            .query(UUID.class)
            .optional();
    }

    public void saveAddReceipt(UUID accountId, UUID actionId, UUID entryId) {
        jdbc.sql("""
            INSERT INTO tracking.time_entry_add_receipt (account_id, action_id, time_entry_id)
            VALUES (:accountId, :actionId, :entryId)
            """)
            .param("accountId", accountId)
            .param("actionId", actionId)
            .param("entryId", entryId)
            .update();
    }

    public HistorySnapshot history(UUID accountId, Instant startAt, Instant endAt) {
        // A single statement keeps the continuation check and candidate rows on the same snapshot.
        return jdbc.sql("""
            SELECT candidates.*, earlier.present AS has_earlier
            FROM (
                SELECT EXISTS (
                    SELECT 1 FROM tracking.time_entry
                    WHERE account_id = :accountId
                        AND tstzrange(start_at, end_at, '[)') && tstzrange(NULL, :startAt, '[)')
                ) AS present
            ) AS earlier
            LEFT JOIN LATERAL (
                SELECT entry_id, start_at, end_at, description, version
                FROM tracking.time_entry
                WHERE account_id = :accountId
                    AND tstzrange(start_at, end_at, '[)') && tstzrange(:startAt, :endAt, '[)')
            ) AS candidates ON TRUE
            """)
            .param("accountId", accountId)
            .param("startAt", startAt.atOffset(ZoneOffset.UTC))
            .param("endAt", endAt.atOffset(ZoneOffset.UTC))
            .query(rows -> {
                var candidates = new ArrayList<StoredEntry>();
                rows.next();
                boolean hasEarlier = rows.getBoolean("has_earlier");
                do {
                    if (rows.getObject("entry_id") != null) {
                        candidates.add(entry(rows));
                    }
                } while (rows.next());
                return new HistorySnapshot(List.copyOf(candidates), hasEarlier);
            });
    }

    private static StoredEntry entry(ResultSet row) throws SQLException {
        return new StoredEntry(
            row.getObject("entry_id", UUID.class),
            row.getObject("start_at", OffsetDateTime.class).toInstant(),
            row.getObject("end_at", OffsetDateTime.class).toInstant(),
            row.getString("description"),
            row.getLong("version"));
    }

    public record HistorySnapshot(List<StoredEntry> entries, boolean hasEarlier) {}

    public record StoredEntry(UUID entryId, Instant startAt, Instant endAt, String description, long version) {}
}
