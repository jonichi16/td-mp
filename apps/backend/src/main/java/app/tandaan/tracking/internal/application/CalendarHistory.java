package app.tandaan.tracking.internal.application;

import app.tandaan.accounts.access.AccountAccess;
import app.tandaan.tracking.internal.application.TimeEntries.TimeEntry;
import app.tandaan.tracking.internal.persistence.TimeEntryRecords;
import app.tandaan.tracking.internal.persistence.TimeEntryRecords.StoredEntry;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.stereotype.Service;

@Service
public class CalendarHistory {
    private static final int PAGE_DAYS = 7;
    public static final LocalDate OLDEST_PAGE_END = LocalDate.of(0, 1, PAGE_DAYS);
    private static final Comparator<Portion> PORTION_ORDER = Comparator.comparing(Portion::startAt).reversed()
        .thenComparing(portion -> portion.timeEntry().entryId().toString());

    private final AccountAccess accounts;
    private final TimeEntryRecords entries;
    private final Clock clock;

    CalendarHistory(AccountAccess accounts, TimeEntryRecords entries, Clock clock) {
        this.accounts = accounts;
        this.entries = entries;
        this.clock = clock;
    }

    public Page page(LocalDate through, String expectedTimeZone) {
        var account = accounts.requireReadyAccount();
        var zone = account.timeZone();
        String timeZone = zone.getId();
        if (expectedTimeZone != null && !timeZone.equals(expectedTimeZone)) {
            throw new TimeZoneChanged(timeZone);
        }
        if (through == null) {
            through = LocalDate.now(clock.withZone(zone));
        }
        var from = through.minusDays(PAGE_DAYS - 1L);
        var windows = new CalendarDayWindows(from, through, zone);
        var snapshot = entries.history(account.accountId(), windows.startAt(), windows.endAt());

        var days = new ArrayList<Day>(PAGE_DAYS);
        for (var date = through; !date.isBefore(from); date = date.minusDays(1)) {
            days.add(day(date, windows.on(date), snapshot.entries()));
        }

        boolean earlier = snapshot.hasEarlier() || windows.before(from).stream().anyMatch(window ->
            snapshot.entries().stream().anyMatch(entry -> window.overlaps(entry.startAt(), entry.endAt())));
        var nextThrough = from.minusDays(1);
        var next = earlier && !nextThrough.isBefore(OLDEST_PAGE_END) ? new Continuation(nextThrough, timeZone) : null;
        return new Page(timeZone, from, through, List.copyOf(days), next);
    }

    private static Day day(LocalDate date, List<CalendarDayWindows.Window> windows, List<StoredEntry> entries) {
        var portions = new ArrayList<Portion>();
        long totalMicros = 0;
        for (var window : windows) {
            for (var entry : entries) {
                var clipped = window.clip(entry.startAt(), entry.endAt());
                if (clipped != null) {
                    var durationMicros = Duration.between(clipped.startAt(), clipped.endAt()).toNanos() / 1_000;
                    portions.add(new Portion(clipped.startAt(), clipped.endAt(), durationMicros, TimeEntry.from(entry)));
                    totalMicros += durationMicros;
                }
            }
        }
        portions.sort(PORTION_ORDER);
        return new Day(date, totalMicros, List.copyOf(portions));
    }

    public record Page(String timeZone, LocalDate from, LocalDate through, List<Day> days, Continuation next) {}

    public record Day(LocalDate date, long totalMicros, List<Portion> portions) {}

    public record Portion(Instant startAt, Instant endAt, long durationMicros, TimeEntry timeEntry) {}

    public record Continuation(LocalDate through, String timeZone) {}

    public static final class TimeZoneChanged extends RuntimeException {
        private final String currentTimeZone;

        private TimeZoneChanged(String currentTimeZone) {
            this.currentTimeZone = currentTimeZone;
        }

        public String currentTimeZone() {
            return currentTimeZone;
        }
    }
}
