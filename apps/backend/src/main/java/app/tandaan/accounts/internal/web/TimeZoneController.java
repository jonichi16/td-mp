package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.TimeZoneSetup;
import jakarta.servlet.http.HttpServletRequest;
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
        return AccountProblems.validation("/timeZone", "invalid-time-zone", "Choose a named IANA time zone.");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail malformedRequest() {
        return AccountProblems.malformedRequest();
    }
}
