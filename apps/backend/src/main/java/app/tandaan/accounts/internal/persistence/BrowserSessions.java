package app.tandaan.accounts.internal.persistence;

import app.tandaan.accounts.internal.application.ActiveBrowserSession;
import app.tandaan.accounts.internal.application.Secrets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class BrowserSessions {
    private static final Duration IDLE_LIFETIME = Duration.ofDays(1);
    private static final Duration ABSOLUTE_LIFETIME = Duration.ofDays(7);

    private final JdbcClient jdbc;
    private final Clock clock;

    BrowserSessions(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public ActiveBrowserSession touch(String cookie) {
        if (!Secrets.isToken(cookie)) {
            return null;
        }

        Instant now = clock.instant();
        byte[] digest = Secrets.digest(cookie);
        return jdbc.sql("""
            WITH active AS (
                UPDATE accounts.browser_session
                SET idle_until = LEAST(expires_at, GREATEST(idle_until, :idleUntil))
                WHERE digest = :digest AND idle_until > :now
                RETURNING account_id, csrf_secret
            )
            SELECT active.account_id, active.csrf_secret, account.email, account.time_zone
            FROM active LEFT JOIN accounts.account ON account.id = active.account_id
            """)
            .param("digest", digest)
            .param("idleUntil", utc(now.plus(IDLE_LIFETIME)))
            .param("now", utc(now))
            .query((result, row) -> new ActiveBrowserSession(
                digest,
                result.getString("csrf_secret"),
                result.getObject("account_id", UUID.class),
                result.getString("email"),
                result.getString("time_zone")))
            .optional()
            .orElse(null);
    }

    public String create(UUID accountId, String csrfSecret) {
        Instant now = clock.instant();
        String cookie = Secrets.randomToken();
        jdbc.sql("""
            INSERT INTO accounts.browser_session (digest, account_id, csrf_secret, idle_until, expires_at)
            VALUES (:digest, :accountId, :csrfSecret, :idleUntil, :expiresAt)
            """)
            .param("digest", Secrets.digest(cookie))
            .param("accountId", accountId)
            .param("csrfSecret", csrfSecret)
            .param("idleUntil", utc(now.plus(IDLE_LIFETIME)))
            .param("expiresAt", utc(now.plus(ABSOLUTE_LIFETIME)))
            .update();
        return cookie;
    }

    public boolean delete(ActiveBrowserSession session) {
        return session != null && jdbc.sql("DELETE FROM accounts.browser_session WHERE digest = :digest")
            .param("digest", session.digest())
            .update() == 1;
    }

    public void deleteForAccount(UUID accountId) {
        jdbc.sql("DELETE FROM accounts.browser_session WHERE account_id = :accountId")
            .param("accountId", accountId)
            .update();
    }

    public void purgeExpired(Instant now) {
        jdbc.sql("DELETE FROM accounts.browser_session WHERE idle_until <= :now")
            .param("now", utc(now))
            .update();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant.atOffset(ZoneOffset.UTC);
    }
}
