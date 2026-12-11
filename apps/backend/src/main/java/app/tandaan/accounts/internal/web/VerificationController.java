package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.EmailAddress;
import app.tandaan.accounts.internal.application.Verification;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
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
    VerificationController(Verification verification) {
        this.verification = verification;
    }

    @PostMapping(path = "/request", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> requestLink(@RequestBody JsonNode body, HttpServletRequest request) {
        EmailAddress email = EmailAddress.parse(text(body, "email"));
        if (email == null) {
            return ResponseEntity.of(
                AccountProblems.validation("/email", "invalid-email", "Enter a valid email address.")).build();
        }
        if (!verification.requestLink(email, request.getRemoteAddr())) {
            return ResponseEntity.of(AccountProblems.problem(HttpStatus.TOO_MANY_REQUESTS, "rate-limited",
                "Try requesting a link again later.")).build();
        }
        return ResponseEntity.accepted().build();
    }

    @PostMapping(path = "/complete", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> complete(@RequestBody JsonNode body, HttpServletRequest request, HttpServletResponse response) {
        var account = verification.complete(text(body, "token"), text(body, "password"),
            BrowserSessionFilter.activeSession(request));
        BrowserSessionFilter.setCookie(response, account.sessionCookie());
        return ResponseEntity.ok(SessionController.SessionView.signedIn(account.email(), null));
    }

    @ExceptionHandler(Verification.InvalidPassword.class)
    ProblemDetail invalidPassword(Verification.InvalidPassword failure) {
        return switch (failure.rejection()) {
            case LENGTH -> AccountProblems.validation("/password", "password-length", "Use 15 to 128 characters.");
            case BLOCKED -> AccountProblems.validation("/password", "password-blocked", "Choose a password that is harder to guess.");
        };
    }

    @ExceptionHandler(Verification.InvalidLink.class)
    ProblemDetail invalidLink() {
        return AccountProblems.problem(HttpStatus.UNPROCESSABLE_CONTENT, "invalid-link",
            "This verification link has expired or is unusable.");
    }

    @ExceptionHandler(Verification.AccountAlreadyExists.class)
    ProblemDetail accountAlreadyExists() {
        return AccountProblems.problem(HttpStatus.CONFLICT, "account-already-exists",
            "Sign in or reset your password to continue.");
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
