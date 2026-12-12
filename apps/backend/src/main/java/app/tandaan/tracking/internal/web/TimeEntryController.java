package app.tandaan.tracking.internal.web;

import static app.tandaan.tracking.internal.web.TrackingRequests.parseUuid;
import static app.tandaan.tracking.internal.web.TrackingRequests.problem;
import static app.tandaan.tracking.internal.web.TrackingRequests.requireConcreteTag;
import static app.tandaan.tracking.internal.web.TrackingRequests.requiredText;

import app.tandaan.tracking.internal.application.TimeEntries;
import app.tandaan.tracking.internal.application.TimeEntries.AddReceipt;
import app.tandaan.tracking.internal.application.TimeEntries.Endpoint;
import app.tandaan.tracking.internal.application.TimeEntries.EndpointChanges;
import app.tandaan.tracking.internal.application.TimeEntries.EntryChanges;
import app.tandaan.tracking.internal.application.TimeEntries.ManualEntry;
import app.tandaan.tracking.internal.application.TimeEntries.TimeEntry;
import app.tandaan.tracking.internal.web.TrackingRequests.MalformedRequest;
import app.tandaan.tracking.internal.web.TrackingRequests.PreconditionRequired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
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

    @PatchMapping(path = "/{entryId}", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<TimeEntry> edit(@PathVariable String entryId, @RequestHeader HttpHeaders headers,
                                   @RequestBody JsonNode input) {
        var entry = entries.edit(parseUuid(entryId), () -> requireConcreteTag(headers), () -> entryChanges(input));
        return ResponseEntity.ok().eTag(entry.etag()).body(entry);
    }

    @DeleteMapping("/{entryId}")
    ResponseEntity<Void> delete(@PathVariable String entryId, @RequestHeader HttpHeaders headers) {
        entries.delete(parseUuid(entryId), () -> requireConcreteTag(headers));
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(TimeEntries.StaleEntry.class)
    ProblemDetail staleEntry() {
        return problem(HttpStatus.PRECONDITION_FAILED, "stale-time-entry", "The Time Entry changed. Review the current version.");
    }

    @ExceptionHandler(PreconditionRequired.class)
    ProblemDetail preconditionRequired() {
        return problem(HttpStatus.PRECONDITION_REQUIRED, "precondition-required", "Supply one strong Time Entry ETag in If-Match.");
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

    private static EntryChanges entryChanges(JsonNode input) {
        boolean editStart = input.has("start");
        boolean editEnd = input.has("end");
        boolean editDescription = input.has("description");
        if (!editStart && !editEnd && !editDescription) {
            throw new MalformedRequest();
        }
        var endpoints = editStart || editEnd ? new EndpointChanges(
            requiredText(input.path("timeZone")),
            editStart ? endpoint(input.path("start")) : null,
            editEnd ? endpoint(input.path("end")) : null) : null;
        return new EntryChanges(endpoints, editDescription, optionalText(input.path("description")));
    }

    private static Endpoint endpoint(JsonNode input) {
        return new Endpoint(requiredText(input.path("localDateTime")), optionalText(input.path("offset")));
    }

    private static String optionalText(JsonNode value) {
        return value.isMissingNode() || value.isNull() ? null : requiredText(value);
    }
}
