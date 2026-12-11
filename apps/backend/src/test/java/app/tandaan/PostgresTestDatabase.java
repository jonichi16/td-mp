package app.tandaan;

import org.testcontainers.postgresql.PostgreSQLContainer;

public final class PostgresTestDatabase {
    private static final PostgreSQLContainer CONTAINER = new PostgreSQLContainer("postgres:18.6");

    static {
        // Both suites share one container; Testcontainers reaps it when the test JVM exits.
        CONTAINER.start();
    }

    private PostgresTestDatabase() {}

    public static PostgreSQLContainer container() {
        return CONTAINER;
    }
}
