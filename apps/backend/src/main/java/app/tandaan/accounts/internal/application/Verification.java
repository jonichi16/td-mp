package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.Accounts;
import app.tandaan.accounts.internal.persistence.BrowserSessions;
import app.tandaan.accounts.internal.persistence.EmailRequestLimits;
import app.tandaan.accounts.internal.persistence.VerificationLinks;
import java.time.Clock;
import java.time.Duration;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Verification {
    private final Clock clock;
    private final EmailRequestLimits limits;
    private final VerificationLinks links;
    private final AccountMail mail;
    private final Accounts accounts;
    private final AccountPasswords passwords;
    private final BrowserSessions sessions;

    Verification(Clock clock, EmailRequestLimits limits, VerificationLinks links, AccountMail mail,
                 Accounts accounts, AccountPasswords passwords, BrowserSessions sessions) {
        this.clock = clock;
        this.limits = limits;
        this.links = links;
        this.mail = mail;
        this.accounts = accounts;
        this.passwords = passwords;
        this.sessions = sessions;
    }

    @Transactional
    public boolean requestLink(EmailAddress email, String clientIp) {
        if (!limits.allowVerificationIp(clientIp, clock.instant())) {
            return false;
        }
        String key = email.key();
        limits.lockAddress(key);
        var now = clock.instant();
        if (limits.canSendToAddress(key, now)) {
            String token = Secrets.randomToken();
            if (links.issue(email, token, now.plus(Duration.ofHours(24)))) {
                limits.recordAddressEmail(key, now);
                mail.verificationLink(email, token);
            }
        }
        return true;
    }

    @Transactional
    public VerifiedAccount complete(String token, String password, ActiveBrowserSession currentSession) {
        var rejection = passwords.reject(password);
        if (rejection != null) {
            throw new InvalidPassword(rejection);
        }

        if (!Secrets.isToken(token)) {
            throw new InvalidLink();
        }
        byte[] digest = Secrets.digest(token);
        var candidate = links.findUnexpired(digest, clock.instant()).orElseThrow(InvalidLink::new);
        String key = candidate.email().key();
        limits.lockAddress(key);
        // Read again once resends and other completions for the address cannot intervene.
        var link = links.findUnexpired(digest, clock.instant()).orElseThrow(InvalidLink::new);
        if (link.invalidated()) {
            throw new AccountAlreadyExists();
        }

        var account = accounts.create(link.email(), passwords.hash(password)).orElseThrow(AccountAlreadyExists::new);
        links.invalidateForEmail(key);
        sessions.delete(currentSession);
        return new VerifiedAccount(link.email().value(), sessions.create(account, Secrets.randomToken()));
    }

    public record VerifiedAccount(String email, String sessionCookie) {}

    public static class InvalidPassword extends RuntimeException {
        private final AccountPasswords.Rejection rejection;

        InvalidPassword(AccountPasswords.Rejection rejection) {
            this.rejection = rejection;
        }

        public AccountPasswords.Rejection rejection() {
            return rejection;
        }
    }

    public static class InvalidLink extends RuntimeException {}

    public static class AccountAlreadyExists extends RuntimeException {}
}
