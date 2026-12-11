package app.tandaan.tracking.internal.web;

import app.tandaan.tracking.internal.application.TimeEntries;
import app.tandaan.tracking.internal.application.TimeEntries.AddReceipt;
import app.tandaan.tracking.internal.application.TimeEntries.Endpoint;
import app.tandaan.tracking.internal.application.TimeEntries.ManualEntry;
import app.tandaan.tracking.internal.application.TimeEntries.TimeEntry;
import java.net.URI;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping(path = "/api/time-entries", produces = MediaType.APPLICATION_JSON_VALUE)
class TimeEntryController {
    private final TimeEntries entries;

    TimeEntryController(TimeEntries entries) {
        this.entries = entries;
    }

    @GetMapping("/{entryId}")
    ResponseEntity<TimeEntry> read(@PathVariable String entryId) {
        var entry = entries.read(parseUuid(entryId));
        return ResponseEntity.ok().eTag(entry.etag()).body(entry);
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    AddReceipt add(@RequestBody JsonNode input) {
        var actionId = parseUuid(requiredText(input.path("actionId")));
        return entries.add(actionId, () -> new ManualEntry(
            requiredText(input.path("timeZone")),
            endpoint(input.path("start")),
            endpoint(input.path("end")),
            optionalText(input.path("description"))));
    }

    @ExceptionHandler(TimeEntries.EntryNotFound.class)
    ProblemDetail entryNotFound() {
        return problem(HttpStatus.NOT_FOUND, "not-found", "Time Entry not found.");
    }

    @ExceptionHandler({MalformedRequest.class, HttpMessageNotReadableException.class})
    ProblemDetail malformedRequest() {
        return problem(HttpStatus.BAD_REQUEST, "malformed-request", "Supply a valid Time Entry request.");
    }

    @ExceptionHandler(TimeEntries.TimeZoneChanged.class)
    ProblemDetail timeZoneChanged(TimeEntries.TimeZoneChanged changed) {
        var problem = problem(HttpStatus.CONFLICT, "time-zone-changed", "The saved time zone changed. Review the times before saving.");
        problem.setProperty("currentTimeZone", changed.currentTimeZone);
        return problem;
    }

    @ExceptionHandler(TimeEntries.ValidationFailed.class)
    ProblemDetail validationFailed(TimeEntries.ValidationFailed failure) {
        var problem = problem(HttpStatus.UNPROCESSABLE_CONTENT, "validation-failed", "Check the marked fields.");
        problem.setProperty("errors", failure.errors);
        return problem;
    }

    @ExceptionHandler(TimeEntries.EntryOverlap.class)
    ProblemDetail entryOverlap(TimeEntries.EntryOverlap overlap) {
        var problem = problem(HttpStatus.CONFLICT, "time-entry-overlap", "These times overlap a completed Time Entry.");
        problem.setProperty("timeEntry", overlap.timeEntry);
        return problem;
    }

    @ExceptionHandler(TimeEntries.RunningTimerConflict.class)
    ProblemDetail runningTimerConflict(TimeEntries.RunningTimerConflict conflict) {
        var problem = problem(HttpStatus.CONFLICT, "running-timer-conflict", "End must be at or before the running Timer's start.");
        problem.setProperty("runningTimer", conflict.runningTimer);
        return problem;
    }

    private static Endpoint endpoint(JsonNode input) {
        return new Endpoint(requiredText(input.path("localDateTime")), optionalText(input.path("offset")));
    }

    private static String requiredText(JsonNode value) {
        if (!value.isString()) {
            throw new MalformedRequest();
        }
        return value.asString();
    }

    private static String optionalText(JsonNode value) {
        return value.isMissingNode() || value.isNull() ? null : requiredText(value);
    }

    private static UUID parseUuid(String value) {
        UUID id;
        try {
            id = UUID.fromString(value);
        } catch (IllegalArgumentException invalid) {
            throw new MalformedRequest();
        }
        if (!id.toString().equalsIgnoreCase(value)) {
            throw new MalformedRequest();
        }
        return id;
    }

    private static ProblemDetail problem(HttpStatus status, String type, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("/api/problems/" + type));
        return problem;
    }

    private static final class MalformedRequest extends RuntimeException {}
}
