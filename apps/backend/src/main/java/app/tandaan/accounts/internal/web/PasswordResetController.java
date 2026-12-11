package app.tandaan.accounts.internal.web;

import static app.tandaan.accounts.internal.web.AccountLinkRequest.text;

import app.tandaan.accounts.internal.application.EmailLinkRequests;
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
    private final EmailLinkRequests linkRequests;


    PasswordResetController(PasswordReset passwordReset, EmailLinkRequests linkRequests) {
        this.passwordReset = passwordReset;
        this.linkRequests = linkRequests;
    }

    @PostMapping(path = "/request", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> requestLink(@RequestBody JsonNode body, HttpServletRequest request) {
        return AccountLinkRequest.handle(body, request, linkRequests::requestPasswordReset);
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
}
