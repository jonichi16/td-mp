package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.Accounts;
import java.time.ZoneId;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TimeZoneSetup {
    private static final Set<String> NAMED_ZONES = ZoneId.getAvailableZoneIds();
    private final Accounts accounts;

    TimeZoneSetup(Accounts accounts) {
        this.accounts = accounts;
    }

    @Transactional
    public void save(ActiveBrowserSession session, String timeZone) {
        if (timeZone == null || !NAMED_ZONES.contains(timeZone)) {
            throw new InvalidTimeZone();
        }
        accounts.updateTimeZone(session.accountId(), timeZone);
    }

    public static final class InvalidTimeZone extends RuntimeException {}
}
