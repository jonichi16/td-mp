package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.ActiveBrowserSession;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SessionController {
    @GetMapping(path = "/api/session", produces = MediaType.APPLICATION_JSON_VALUE)
    SessionView session(HttpServletRequest request) {
        return SessionView.from(BrowserSessionFilter.activeSession(request));
    }

    @GetMapping(path = "/api/csrf", produces = MediaType.APPLICATION_JSON_VALUE)
    CsrfView csrf(HttpServletRequest request, CsrfToken token) {
        return new CsrfView(token.getToken(), session(request));
    }

    record CsrfView(String token, SessionView session) {}

    sealed interface SessionView {
        static SessionView from(ActiveBrowserSession session) {
            if (session == null || session.accountId() == null) {
                return new SignedOut("signedOut");
            }
            return signedIn(session.email(), session.timeZone());
        }

        static SessionView signedIn(String email, String timeZone) {
            return new SignedIn(timeZone == null ? "setupRequired" : "ready", email, timeZone);
        }
    }

    record SignedOut(String state) implements SessionView {}

    record SignedIn(String state, String email, String timeZone) implements SessionView {}
}
