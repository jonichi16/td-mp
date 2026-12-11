package app.tandaan.accounts.internal.web;

import static app.tandaan.accounts.internal.web.AccountLinkRequest.text;

import app.tandaan.accounts.internal.application.EmailLinkRequests;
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
    private final EmailLinkRequests linkRequests;

    VerificationController(Verification verification, EmailLinkRequests linkRequests) {
        this.verification = verification;
        this.linkRequests = linkRequests;
    }

    @PostMapping(path = "/request", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> requestLink(@RequestBody JsonNode body, HttpServletRequest request) {
        return AccountLinkRequest.handle(body, request, linkRequests::requestVerification);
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
        return AccountProblems.invalidPassword(failure.rejection());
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
}
