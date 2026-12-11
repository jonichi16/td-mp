package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.EmailAddress;
import jakarta.servlet.http.HttpServletRequest;
import java.util.function.BiPredicate;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import tools.jackson.databind.JsonNode;

final class AccountLinkRequest {
    private AccountLinkRequest() {}

    static ResponseEntity<?> handle(JsonNode body, HttpServletRequest request, BiPredicate<EmailAddress, String> issue) {
        EmailAddress email = EmailAddress.parse(text(body, "email"));
        if (email == null) {
            return ResponseEntity.of(
                AccountProblems.validation("/email", "invalid-email", "Enter a valid email address.")).build();
        }
        if (!issue.test(email, request.getRemoteAddr())) {
            return ResponseEntity.of(AccountProblems.problem(HttpStatus.TOO_MANY_REQUESTS, "rate-limited",
                "Try requesting a link again later.")).build();
        }
        return ResponseEntity.accepted().build();
    }

    static String text(JsonNode body, String field) {
        JsonNode value = body.path(field);
        return value.isString() ? value.asString() : null;
    }
}
