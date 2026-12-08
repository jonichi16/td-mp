package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.BrowserSessionAccess;
import app.tandaan.accounts.internal.application.Secrets;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.security.web.csrf.DefaultCsrfToken;

final class BrowserCsrfTokens implements CsrfTokenRepository {
    private static final String HEADER = "X-CSRF-TOKEN";

    private final BrowserSessionAccess sessions;

    BrowserCsrfTokens(BrowserSessionAccess sessions) {
        this.sessions = sessions;
    }

    @Override
    public CsrfToken generateToken(HttpServletRequest request) {
        return token(Secrets.randomToken());
    }

    @Override
    public void saveToken(CsrfToken token, HttpServletRequest request, HttpServletResponse response) {
        // Provision an anonymous session only when the browser explicitly fetches a CSRF token.
        if (token != null && "GET".equals(request.getMethod())
                && "/api/csrf".equals(request.getServletPath())) {
            BrowserSessionFilter.setCookie(response, sessions.provisionAnonymous(token.getToken()));
        }
    }

    @Override
    public CsrfToken loadToken(HttpServletRequest request) {
        var session = BrowserSessionFilter.activeSession(request);
        return session == null ? null : token(session.csrfSecret());
    }

    private static CsrfToken token(String value) {
        return new DefaultCsrfToken(HEADER, "_csrf", value);
    }
}
