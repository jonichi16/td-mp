package app.tandaan.tracking.internal.persistence;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class TimerRecords {
    private final JdbcClient jdbc;

    TimerRecords(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public CurrentTimer current(UUID accountId) {
        return jdbc.sql("""
            SELECT clock_timestamp() AS server_now, timer_id, started_at
            FROM (SELECT 1) AS snapshot
            LEFT JOIN tracking.timer_run ON account_id = :accountId AND stopped_at IS NULL
            """)
            .param("accountId", accountId)
            .query((result, row) -> new CurrentTimer(instant(result, "server_now"),
                result.getObject("timer_id", UUID.class) == null ? null : started(result)))
            .single();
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

    public Optional<RunningTimer> findStartReceipt(UUID accountId, UUID actionId) {
        return jdbc.sql("""
            SELECT run.timer_id, run.started_at
            FROM tracking.timer_start_receipt AS receipt
            JOIN tracking.timer_run AS run USING (account_id, timer_id)
            WHERE receipt.account_id = :accountId AND receipt.action_id = :actionId
            """)
            .param("accountId", accountId)
            .param("actionId", actionId)
            .query((result, row) -> started(result))
            .optional();
    }

    public Optional<RunningTimer> findRunning(UUID accountId) {
        return jdbc.sql("""
            SELECT timer_id, started_at FROM tracking.timer_run
            WHERE account_id = :accountId AND stopped_at IS NULL
            """)
            .param("accountId", accountId)
            .query((result, row) -> started(result))
            .optional();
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

    public void insertTimer(UUID accountId, RunningTimer timer) {
        jdbc.sql("""
            INSERT INTO tracking.timer_run (account_id, timer_id, started_at)
            VALUES (:accountId, :timerId, :startedAt)
            """)
            .param("accountId", accountId)
            .param("timerId", timer.timerId())
            .param("startedAt", timer.startedAt().atOffset(ZoneOffset.UTC))
            .update();
    }

    public void saveStartReceipt(UUID accountId, UUID actionId, UUID timerId) {
        jdbc.sql("""
            INSERT INTO tracking.timer_start_receipt (account_id, action_id, timer_id)
            VALUES (:accountId, :actionId, :timerId)
            """)
            .param("accountId", accountId)
            .param("actionId", actionId)
            .param("timerId", timerId)
            .update();
    }

    public Optional<TimerRun> findRun(UUID accountId, UUID timerId) {
        return jdbc.sql("""
            SELECT started_at, stopped_at, time_entry_id FROM tracking.timer_run
            WHERE account_id = :accountId AND timer_id = :timerId
            """)
            .param("accountId", accountId)
            .param("timerId", timerId)
            .query((result, row) -> new TimerRun(instant(result, "started_at"), instant(result, "stopped_at"),
                result.getObject("time_entry_id", UUID.class)))
            .optional();
    }

    public void complete(UUID accountId, StoppedTimer stopped) {
        var end = stopped.stoppedAt().atOffset(ZoneOffset.UTC);
        jdbc.sql("""
            UPDATE tracking.timer_run SET stopped_at = :end, time_entry_id = :entryId
            WHERE account_id = :accountId AND timer_id = :timerId
            """)
            .param("end", end)
            .param("entryId", stopped.timeEntryId())
            .param("accountId", accountId)
            .param("timerId", stopped.timerId())
            .update();
        jdbc.sql("""
            INSERT INTO tracking.time_entry (account_id, entry_id, start_at, end_at)
            VALUES (:accountId, :entryId, :start, :end)
            """)
            .param("accountId", accountId)
            .param("entryId", stopped.timeEntryId())
            .param("start", stopped.startedAt().atOffset(ZoneOffset.UTC))
            .param("end", end)
            .update();
    }

    private static RunningTimer started(ResultSet result) throws SQLException {
        return new RunningTimer(result.getObject("timer_id", UUID.class), instant(result, "started_at"));
    }

    private static Instant instant(ResultSet result, String column) throws SQLException {
        var timestamp = result.getObject(column, OffsetDateTime.class);
        return timestamp == null ? null : timestamp.toInstant();
    }

    public record CurrentTimer(Instant serverNow, RunningTimer runningTimer) {}

    public record RunningTimer(UUID timerId, Instant startedAt) {}

    public record TimerRun(Instant startedAt, Instant stoppedAt, UUID timeEntryId) {}

    public record StoppedTimer(UUID timerId, Instant startedAt, Instant stoppedAt, UUID timeEntryId) {}
}
