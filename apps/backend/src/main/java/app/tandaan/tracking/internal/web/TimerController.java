package app.tandaan.tracking.internal.web;

import app.tandaan.tracking.internal.application.SharedTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.CurrentTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.RunningTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.StoppedTimer;
import java.net.URI;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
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
@RequestMapping(path = "/api/timers", produces = MediaType.APPLICATION_JSON_VALUE)
class TimerController {
    private final SharedTimer timer;

    TimerController(SharedTimer timer) {
        this.timer = timer;
    }

    @GetMapping("/current")
    CurrentTimer current() {
        return timer.current();
    }

    @PostMapping(path = "/start", consumes = MediaType.APPLICATION_JSON_VALUE)
    RunningTimer start(@RequestBody JsonNode input) {
        var value = input.path("actionId");
        if (!value.isString()) {
            throw new MalformedRequest();
        }
        return timer.start(parseUuid(value.asString()));
    }

    @PostMapping("/{timerId}/stop")
    StoppedTimer stop(@PathVariable String timerId) {
        return timer.stop(parseUuid(timerId));
    }

    @ExceptionHandler(SharedTimer.TimerNotFound.class)
    ProblemDetail timerNotFound() {
        return problem(HttpStatus.NOT_FOUND, "not-found", "Timer not found.");
    }

    @ExceptionHandler({MalformedRequest.class, HttpMessageNotReadableException.class})
    ProblemDetail malformedRequest() {
        return problem(HttpStatus.BAD_REQUEST, "malformed-request", "Supply a valid action or Timer identifier.");
    }

    @ExceptionHandler(SharedTimer.RetryableClock.class)
    ProblemDetail retryableClock() {
        return problem(HttpStatus.SERVICE_UNAVAILABLE, "retryable-clock", "The server clock prevented the Timer action. Try again.");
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
