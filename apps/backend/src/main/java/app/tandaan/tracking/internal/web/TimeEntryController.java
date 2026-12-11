package app.tandaan.tracking.internal.web;

import app.tandaan.tracking.internal.application.TimeEntries;
import app.tandaan.tracking.internal.application.TimeEntries.TimeEntry;
import java.net.URI;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(path = "/api/time-entries", produces = MediaType.APPLICATION_JSON_VALUE)
class TimeEntryController {
    private final TimeEntries entries;

    TimeEntryController(TimeEntries entries) {
        this.entries = entries;
    }

    @GetMapping("/{entryId}")
    ResponseEntity<TimeEntry> read(@PathVariable String entryId) {
        UUID id;
        try {
            id = UUID.fromString(entryId);
        } catch (IllegalArgumentException invalid) {
            throw new MalformedEntryId();
        }
        if (!id.toString().equalsIgnoreCase(entryId)) {
            throw new MalformedEntryId();
        }
        var entry = entries.read(id);
        return ResponseEntity.ok().eTag(entry.etag()).body(entry);
    }

    @ExceptionHandler(TimeEntries.EntryNotFound.class)
    ProblemDetail entryNotFound() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "Time Entry not found.");
        problem.setType(URI.create("/api/problems/not-found"));
        return problem;
    }

    @ExceptionHandler(MalformedEntryId.class)
    ProblemDetail malformedEntryId() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Supply a valid Time Entry identifier.");
        problem.setType(URI.create("/api/problems/malformed-request"));
        return problem;
    }

    private static final class MalformedEntryId extends RuntimeException {}
}
