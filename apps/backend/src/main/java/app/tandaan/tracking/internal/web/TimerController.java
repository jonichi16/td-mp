package app.tandaan.tracking.internal.web;

import static app.tandaan.tracking.internal.web.TrackingRequests.parseUuid;
import static app.tandaan.tracking.internal.web.TrackingRequests.problem;
import static app.tandaan.tracking.internal.web.TrackingRequests.requiredText;

import app.tandaan.tracking.internal.application.SharedTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.CurrentTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.TimerStart;
import app.tandaan.tracking.internal.persistence.TimerRecords.StoppedTimer;
import app.tandaan.tracking.internal.web.TrackingRequests.MalformedRequest;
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
    TimerStart start(@RequestBody JsonNode input) {
        return timer.start(parseUuid(requiredText(input.path("actionId"))));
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
}
