package app.tandaan.tracking.internal.web;

import app.tandaan.tracking.internal.application.CalendarHistory;
import java.net.URI;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(path = "/api/history", produces = MediaType.APPLICATION_JSON_VALUE)
class HistoryController {
    private static final Pattern DATE_LABEL = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");
    private final CalendarHistory history;

    HistoryController(CalendarHistory history) {
        this.history = history;
    }

    @GetMapping
    CalendarHistory.Page page(@RequestParam(required = false) String through,
                              @RequestParam(required = false) String timeZone) {
        if (timeZone != null && !ZoneId.getAvailableZoneIds().contains(timeZone)) {
            throw new MalformedQuery();
        }
        return history.page(parseDate(through), timeZone);
    }

    @ExceptionHandler(MalformedQuery.class)
    ProblemDetail malformedQuery() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Supply a valid date or named time zone.");
        problem.setType(URI.create("/api/problems/malformed-request"));
        return problem;
    }

    @ExceptionHandler(CalendarHistory.TimeZoneChanged.class)
    ProblemDetail timeZoneChanged(CalendarHistory.TimeZoneChanged changed) {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "The saved time zone changed. Reload History.");
        problem.setType(URI.create("/api/problems/time-zone-changed"));
        problem.setProperty("currentTimeZone", changed.currentTimeZone());
        return problem;
    }

    private static LocalDate parseDate(String through) {
        if (through == null) {
            return null;
        }
        if (!DATE_LABEL.matcher(through).matches()) {
            throw new MalformedQuery();
        }
        try {
            var date = LocalDate.parse(through);
            if (date.isBefore(CalendarHistory.OLDEST_PAGE_END)) {
                throw new MalformedQuery();
            }
            return date;
        } catch (DateTimeParseException invalid) {
            throw new MalformedQuery();
        }
    }

    private static final class MalformedQuery extends RuntimeException {}
}
