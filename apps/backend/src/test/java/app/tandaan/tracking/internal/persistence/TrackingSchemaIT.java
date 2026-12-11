package app.tandaan.tracking.internal.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import app.tandaan.PostgresTestDatabase;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

class TrackingSchemaIT {
    @Test
    void upgradesAnExistingAccountsDatabaseWithTrackingConstraints() throws Exception {
        var postgres = PostgresTestDatabase.container();
        try (var database = postgres.createConnection(""); var statement = database.createStatement()) {
            statement.execute("CREATE DATABASE tracking_upgrade");
        }
        String url = "jdbc:postgresql://%s:%d/tracking_upgrade".formatted(postgres.getHost(), postgres.getMappedPort(5432));
        Flyway.configure().dataSource(url, postgres.getUsername(), postgres.getPassword()).target("5").load().migrate();

        try (var database = DriverManager.getConnection(url, postgres.getUsername(), postgres.getPassword());
             var statement = database.createStatement()) {
            UUID accountId = UUID.randomUUID();
            UUID otherId = UUID.randomUUID();
            UUID timerId = UUID.randomUUID();
            executeUpdate(database, "INSERT INTO accounts.account VALUES (?, ?, ?, 'existing-hash', 'Asia/Manila')",
                accountId, "old@example.com", "old@example.com");
            executeUpdate(database, "INSERT INTO accounts.account VALUES (?, ?, ?, 'existing-hash', 'Asia/Manila')",
                otherId, "other@example.com", "other@example.com");

            Flyway.configure().dataSource(url, postgres.getUsername(), postgres.getPassword()).load().migrate();
            assertSqlState(statement, "INSERT INTO tracking.account_lock VALUES (gen_random_uuid())", "23503");
            executeUpdate(database, "INSERT INTO tracking.account_lock VALUES (?), (?)", accountId, otherId);
            executeUpdate(database, """
                INSERT INTO tracking.timer_run (account_id, timer_id, started_at) VALUES (?, ?, clock_timestamp())
                """, accountId, timerId);
            assertSqlState(statement, """
                INSERT INTO tracking.timer_run (account_id, timer_id, started_at)
                VALUES ('%s', gen_random_uuid(), clock_timestamp())
                """.formatted(accountId), "23505");
            assertSqlState(statement, """
                UPDATE tracking.timer_run SET stopped_at = started_at, time_entry_id = gen_random_uuid()
                WHERE account_id = '%s'
                """.formatted(accountId), "23514");
            assertSqlState(statement, """
                UPDATE tracking.timer_run SET stopped_at = started_at + interval '1 second'
                WHERE account_id = '%s'
                """.formatted(accountId), "23514");
            assertSqlState(statement, """
                INSERT INTO tracking.timer_start_receipt VALUES ('%s', gen_random_uuid(), '%s')
                """.formatted(otherId, timerId), "23503");

            String entry = """
                INSERT INTO tracking.time_entry (account_id, entry_id, start_at, end_at, version)
                VALUES ('%s', gen_random_uuid(), '2026-01-01T00:00:%sZ', '2026-01-01T00:00:%sZ', %d)
                """;
            assertThat(statement.executeUpdate(entry.formatted(accountId, "01.000001", "02.000001", 1))).isEqualTo(1);
            assertThat(statement.executeUpdate(entry.formatted(accountId, "02.000001", "03.000001", 1))).isEqualTo(1);
            assertThat(statement.executeUpdate(entry.formatted(otherId, "01.000001", "03.000001", 1))).isEqualTo(1);
            assertSqlState(statement, entry.formatted(accountId, "02.000000", "02.000002", 1), "23P01");
            assertSqlState(statement, entry.formatted(accountId, "04", "04", 1), "23514");
            assertSqlState(statement, entry.formatted(accountId, "04", "05", 0), "23514");
        }
    }

    private static void assertSqlState(Statement statement, String sql, String expected) {
        assertThatThrownBy(() -> statement.executeUpdate(sql))
            .isInstanceOfSatisfying(SQLException.class, error -> assertThat(error.getSQLState()).isEqualTo(expected));
    }

    private static void executeUpdate(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) {
                statement.setObject(index + 1, parameters[index]);
            }
            statement.executeUpdate();
        }
    }
}
