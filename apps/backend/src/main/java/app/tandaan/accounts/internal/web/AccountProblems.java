package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.AccountPasswords;
import java.net.URI;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;

final class AccountProblems {
    private AccountProblems() {}

    static ProblemDetail malformedRequest() {
        return problem(HttpStatus.BAD_REQUEST, "malformed-request", "Send a valid JSON request.");
    }

    static ProblemDetail validation(String pointer, String code, String detail) {
        var problem = problem(HttpStatus.UNPROCESSABLE_CONTENT, "validation-failed", "Check the submitted fields.");
        problem.setProperty("errors", List.of(new FieldError(pointer, code, detail)));
        return problem;
    }

    static ProblemDetail invalidPassword(AccountPasswords.Rejection rejection) {
        return switch (rejection) {
            case LENGTH -> validation("/password", "password-length", "Use 15 to 128 characters.");
            case BLOCKED -> validation("/password", "password-blocked", "Choose a password that is harder to guess.");
        };
    }

    static ProblemDetail problem(HttpStatus status, String type, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("/api/problems/" + type));
        return problem;
    }

    private record FieldError(String pointer, String code, String detail) {}
}
