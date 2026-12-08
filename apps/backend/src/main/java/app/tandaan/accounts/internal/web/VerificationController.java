package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.AccountPasswords;
import app.tandaan.accounts.internal.application.EmailAddress;
import app.tandaan.accounts.internal.application.Verification;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.net.URI;
import java.util.List;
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
@RequestMapping("/api/auth/verification")
class VerificationController {
    private final Verification verification;
    private final AccountPasswords passwords;

    VerificationController(Verification verification, AccountPasswords passwords) {
        this.verification = verification;
        this.passwords = passwords;
    }

    @PostMapping(path = "/request", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> requestLink(@RequestBody JsonNode body, HttpServletRequest request) {
        EmailAddress email = EmailAddress.parse(text(body, "email"));
        if (email == null) {
            return ResponseEntity.of(validation("/email", "invalid-email", "Enter a valid email address.")).build();
        }
        if (!verification.requestLink(email, request.getRemoteAddr())) {
            return ResponseEntity.of(problem(HttpStatus.TOO_MANY_REQUESTS, "rate-limited",
                "Try requesting a link again later.")).build();
        }
        return ResponseEntity.accepted().build();
    }

    @PostMapping(path = "/complete", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> complete(@RequestBody JsonNode body, HttpServletRequest request, HttpServletResponse response) {
        String password = text(body, "password");
        var rejection = passwords.reject(password);
        if (rejection != null) {
            var problem = switch (rejection) {
                case LENGTH -> validation("/password", "password-length", "Use 15 to 128 characters.");
                case BLOCKED -> validation("/password", "password-blocked", "Choose a password that is harder to guess.");
            };
            return ResponseEntity.of(problem).build();
        }
        var account = verification.complete(text(body, "token"), password, BrowserSessionFilter.activeSession(request));
        BrowserSessionFilter.setCookie(response, account.sessionCookie());
        return ResponseEntity.ok(new SessionController.SignedIn("setupRequired", account.email(), null));
    }

    @ExceptionHandler(Verification.InvalidLink.class)
    ProblemDetail invalidLink() {
        return problem(HttpStatus.UNPROCESSABLE_CONTENT, "invalid-link", "This verification link has expired or is unusable.");
    }

    @ExceptionHandler(Verification.AccountAlreadyExists.class)
    ProblemDetail accountAlreadyExists() {
        return problem(HttpStatus.CONFLICT, "account-already-exists", "Sign in or reset your password to continue.");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail malformedRequest() {
        return problem(HttpStatus.BAD_REQUEST, "malformed-request", "Send a valid JSON request.");
    }

    private static String text(JsonNode body, String field) {
        JsonNode value = body.path(field);
        return value.isString() ? value.asString() : null;
    }

    private static ProblemDetail validation(String pointer, String code, String detail) {
        var problem = problem(HttpStatus.UNPROCESSABLE_CONTENT, "validation-failed", "Check the submitted fields.");
        problem.setProperty("errors", List.of(new FieldError(pointer, code, detail)));
        return problem;
    }

    private static ProblemDetail problem(HttpStatus status, String type, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("/api/problems/" + type));
        return problem;
    }

    private record FieldError(String pointer, String code, String detail) {}
}
