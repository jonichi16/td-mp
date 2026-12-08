package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.BrowserSessionAccess;
import app.tandaan.accounts.internal.application.SignIn;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/auth")
class AuthenticationController {
    private final SignIn signIn;
    private final BrowserSessionAccess browserSessions;

    AuthenticationController(SignIn signIn, BrowserSessionAccess browserSessions) {
        this.signIn = signIn;
        this.browserSessions = browserSessions;
    }

    @PostMapping(path = "/sign-in", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> signIn(@RequestBody JsonNode body, HttpServletRequest request, HttpServletResponse response) {
        if (!signIn.allowIpAttempt(request.getRemoteAddr())) {
            return problem(HttpStatus.TOO_MANY_REQUESTS, "rate-limited", "Try signing in again later.");
        }
        var signedIn = signIn.authenticate(text(body, "email"), text(body, "password"),
            BrowserSessionFilter.activeSession(request));
        if (signedIn == null) {
            return problem(HttpStatus.UNAUTHORIZED, "invalid-credentials", "Email address or password is incorrect.");
        }
        BrowserSessionFilter.setCookie(response, signedIn.cookie());
        return ResponseEntity.ok(SessionController.SessionView.signedIn(signedIn.email(), signedIn.timeZone()));
    }

    @PostMapping("/sign-out")
    ResponseEntity<Void> signOut(HttpServletRequest request) {
        // Revocation is sufficient and avoids overwriting a newer cookie issued in another tab.
        browserSessions.revoke(BrowserSessionFilter.activeSession(request));
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(SignIn.SessionChanged.class)
    ResponseEntity<ProblemDetail> sessionChanged() {
        return problem(HttpStatus.FORBIDDEN, "csrf-rejected", "Refresh the session before trying again.");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ProblemDetail> malformedRequest() {
        return problem(HttpStatus.BAD_REQUEST, "malformed-request", "Send a valid JSON request.");
    }

    private static String text(JsonNode body, String field) {
        JsonNode value = body.path(field);
        return value.isString() ? value.asString() : null;
    }

    private static ResponseEntity<ProblemDetail> problem(HttpStatus status, String type, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("/api/problems/" + type));
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_PROBLEM_JSON).body(problem);
    }
}
