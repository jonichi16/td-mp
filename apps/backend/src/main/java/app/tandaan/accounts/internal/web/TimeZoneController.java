package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.TimeZoneSetup;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
class TimeZoneController {
    private final TimeZoneSetup setup;

    TimeZoneController(TimeZoneSetup setup) {
        this.setup = setup;
    }

    @PutMapping(path = "/api/account/time-zone", consumes = MediaType.APPLICATION_JSON_VALUE,
        produces = MediaType.APPLICATION_JSON_VALUE)
    SessionController.SessionView update(@RequestBody JsonNode body, HttpServletRequest request) {
        var value = body.path("timeZone");
        String timeZone = value.isString() ? value.asString() : null;
        var session = BrowserSessionFilter.activeSession(request);
        setup.save(session, timeZone);
        return SessionController.SessionView.signedIn(session.email(), timeZone);
    }

    @ExceptionHandler(TimeZoneSetup.InvalidTimeZone.class)
    ProblemDetail invalidTimeZone() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.UNPROCESSABLE_CONTENT, "Check the submitted fields.");
        problem.setType(URI.create("/api/problems/validation-failed"));
        problem.setProperty("errors", List.of(Map.of(
            "pointer", "/timeZone", "code", "invalid-time-zone", "detail", "Choose a named IANA time zone.")));
        return problem;
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail malformedRequest() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Send a valid JSON request.");
        problem.setType(URI.create("/api/problems/malformed-request"));
        return problem;
    }
}
