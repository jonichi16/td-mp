package app.tandaan.tracking.internal.application;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

final class CalendarDayWindows {
    private final Instant startAt;
    private final Instant endAt;
    private final List<OffsetPeriod> periods = new ArrayList<>();

    CalendarDayWindows(LocalDate from, LocalDate through, ZoneId timeZone) {
        // Any instant at which one of these dates occurs lies within these offset bounds.
        startAt = from.atStartOfDay().toInstant(ZoneOffset.MAX);
        endAt = through.plusDays(1).atStartOfDay().toInstant(ZoneOffset.MIN);
        var rules = timeZone.getRules();
        var start = startAt;
        while (start.isBefore(endAt)) {
            var transition = rules.nextTransition(start);
            var end = transition == null ? endAt : earlier(transition.getInstant(), endAt);
            periods.add(new OffsetPeriod(start, end, rules.getOffset(start)));
            start = end;
        }
    }

    Instant startAt() {
        return startAt;
    }

    Instant endAt() {
        return endAt;
    }

    List<Window> on(LocalDate date) {
        return windows(date.atStartOfDay(), date.plusDays(1).atStartOfDay());
    }

    List<Window> before(LocalDate date) {
        return windows(null, date.atStartOfDay());
    }

    private List<Window> windows(LocalDateTime from, LocalDateTime until) {
        var windows = new ArrayList<Window>();
        for (var period : periods) {
            var start = from == null ? period.startAt() : later(period.startAt(), from.toInstant(period.offset()));
            var end = earlier(period.endAt(), until.toInstant(period.offset()));
            if (!start.isBefore(end)) {
                continue;
            }
            if (!windows.isEmpty() && windows.getLast().endAt().equals(start)) {
                // The offset changed while the date stayed the same.
                start = windows.removeLast().startAt();
            }
            windows.add(new Window(start, end));
        }
        return windows;
    }

    private static Instant earlier(Instant first, Instant second) {
        return first.isBefore(second) ? first : second;
    }

    private static Instant later(Instant first, Instant second) {
        return first.isAfter(second) ? first : second;
    }

    record Window(Instant startAt, Instant endAt) {
        boolean overlaps(Instant start, Instant end) {
            return startAt.isBefore(end) && endAt.isAfter(start);
        }

        Window clip(Instant start, Instant end) {
            return overlaps(start, end) ? new Window(later(startAt, start), earlier(endAt, end)) : null;
        }
    }

    private record OffsetPeriod(Instant startAt, Instant endAt, ZoneOffset offset) {}
}
