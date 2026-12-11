package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.internal.application.ActiveBrowserSession;
import app.tandaan.accounts.internal.application.BrowserSessionAccess;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.WebUtils;

final class BrowserSessionFilter extends OncePerRequestFilter {
    private static final String COOKIE_NAME = "__Host-tandaan-session";
    private static final String ACTIVE_SESSION = BrowserSessionFilter.class.getName() + ".ACTIVE_SESSION";

    private final BrowserSessionAccess sessions;

    BrowserSessionFilter(BrowserSessionAccess sessions) {
        this.sessions = sessions;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
        Cookie cookie = WebUtils.getCookie(request, COOKIE_NAME);
        if (cookie != null) {
            ActiveBrowserSession session = sessions.resolve(cookie.getValue());
            if (session != null) {
                request.setAttribute(ACTIVE_SESSION, session);
                if (session.accountId() != null) {
                    var account = new AuthenticatedAccount(session.accountId(), session.timeZone());
                    var auth = UsernamePasswordAuthenticationToken.authenticated(account, null, List.of());
                    var context = SecurityContextHolder.createEmptyContext();
                    context.setAuthentication(auth);
                    SecurityContextHolder.setContext(context);
                }
            }
        }
        chain.doFilter(request, response);
    }

    static ActiveBrowserSession activeSession(HttpServletRequest request) {
        return (ActiveBrowserSession) request.getAttribute(ACTIVE_SESSION);
    }

    static void setCookie(HttpServletResponse response, String value) {
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(COOKIE_NAME, value)
            .secure(true)
            .httpOnly(true)
            .sameSite("Lax")
            .path("/")
            .build()
            .toString());
    }

    record AuthenticatedAccount(UUID id, String timeZone) {}
}
