package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.access.AccountAccess;
import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class AccountAccessProblems {
    @ExceptionHandler(AccountAccess.AuthenticationRequired.class)
    ProblemDetail authenticationRequired() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.UNAUTHORIZED, "Sign in to continue.");
        problem.setType(URI.create("/api/problems/authentication-required"));
        return problem;
    }

    @ExceptionHandler(AccountAccess.SetupRequired.class)
    ProblemDetail setupRequired() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.FORBIDDEN, "Save your time zone to start tracking.");
        problem.setType(URI.create("/api/problems/setup-required"));
        return problem;
    }
}
