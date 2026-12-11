package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.EmailAddress;
import app.tandaan.accounts.internal.application.PasswordReset;
import jakarta.servlet.http.HttpServletRequest;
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
@RequestMapping("/api/auth/password-reset")
class PasswordResetController {
    private final PasswordReset passwordReset;

    PasswordResetController(PasswordReset passwordReset) {
        this.passwordReset = passwordReset;
    }

    @PostMapping(path = "/request", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> requestLink(@RequestBody JsonNode body, HttpServletRequest request) {
        EmailAddress email = EmailAddress.parse(text(body, "email"));
        if (email == null) {
            return ResponseEntity.of(
                AccountProblems.validation("/email", "invalid-email", "Enter a valid email address.")).build();
        }
        if (!passwordReset.requestLink(email, request.getRemoteAddr())) {
            return ResponseEntity.of(AccountProblems.problem(HttpStatus.TOO_MANY_REQUESTS, "rate-limited",
                "Try requesting a link again later.")).build();
        }
        return ResponseEntity.accepted().build();
    }

    @PostMapping(path = "/complete", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Void> complete(@RequestBody JsonNode body) {
        passwordReset.complete(text(body, "token"), text(body, "password"));
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(PasswordReset.InvalidPassword.class)
    ProblemDetail invalidPassword(PasswordReset.InvalidPassword failure) {
        return AccountProblems.invalidPassword(failure.rejection());
    }

    @ExceptionHandler(PasswordReset.InvalidLink.class)
    ProblemDetail invalidLink() {
        return AccountProblems.problem(HttpStatus.UNPROCESSABLE_CONTENT, "invalid-link",
            "This reset link has expired or is unusable.");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail malformedRequest() {
        return AccountProblems.malformedRequest();
    }

    private static String text(JsonNode body, String field) {
        JsonNode value = body.path(field);
        return value.isString() ? value.asString() : null;
    }
}
