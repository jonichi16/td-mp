package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.Accounts;
import app.tandaan.accounts.internal.persistence.BrowserSessions;
import app.tandaan.accounts.internal.persistence.SignInLimits;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SignIn {
    private final Accounts accounts;
    private final AccountPasswords passwords;
    private final BrowserSessions sessions;
    private final SignInLimits limits;

    SignIn(Accounts accounts, AccountPasswords passwords, BrowserSessions sessions, SignInLimits limits) {
        this.accounts = accounts;
        this.passwords = passwords;
        this.sessions = sessions;
        this.limits = limits;
    }

    @Transactional
    public boolean allowIpAttempt(String ip) {
        return limits.reserveIpAttempt(ip);
    }

    @Transactional
    public SignedIn authenticate(String email, String password, ActiveBrowserSession currentSession) {
        EmailAddress address = EmailAddress.parse(email);
        String emailKey = address == null ? "" : address.key();
        if (!limits.allowCredentialCheck(emailKey)) {
            passwords.matches(password, null);
            return null;
        }
        var credentials = accounts.lockCredentials(emailKey);
        if (!passwords.matches(password, credentials == null ? null : credentials.passwordHash())) {
            limits.recordFailure(emailKey);
            return null;
        }
        if (!sessions.delete(currentSession)) {
            throw new SessionChanged();
        }
        limits.clearFailures(emailKey);
        return new SignedIn(credentials.email(), credentials.timeZone(),
            sessions.create(credentials.id(), Secrets.randomToken()));
    }

    public record SignedIn(String email, String timeZone, String cookie) {}

    public static class SessionChanged extends RuntimeException {}
}
