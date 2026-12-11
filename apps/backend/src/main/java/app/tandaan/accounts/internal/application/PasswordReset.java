package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.Accounts;
import app.tandaan.accounts.internal.persistence.BrowserSessions;
import app.tandaan.accounts.internal.persistence.EmailRequestLimits;
import app.tandaan.accounts.internal.persistence.PasswordResetLinks;
import java.time.Clock;
import java.time.Duration;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PasswordReset {
    private final Clock clock;
    private final EmailRequestLimits limits;
    private final PasswordResetLinks links;
    private final AccountMail mail;
    private final Accounts accounts;
    private final AccountPasswords passwords;
    private final BrowserSessions sessions;

    PasswordReset(Clock clock, EmailRequestLimits limits, PasswordResetLinks links, AccountMail mail,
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
        if (!limits.allowPasswordResetIp(clientIp, clock.instant())) {
            return false;
        }
        String key = email.key();
        limits.lockAddress(key);
        var now = clock.instant();
        if (limits.canSendToAddress(key, now)) {
            String token = Secrets.randomToken();
            links.issue(key, token, now.plus(Duration.ofMinutes(30)))
                .ifPresent(verifiedAddress -> {
                    limits.recordAddressEmail(key, now);
                    mail.passwordResetLink(verifiedAddress, token);
                });
        }
        return true;
    }

    @Transactional
    public void complete(String token, String password) {
        var rejection = passwords.reject(password);
        if (rejection != null) {
            throw new InvalidPassword(rejection);
        }
        if (!Secrets.isToken(token)) {
            throw new InvalidLink();
        }
        byte[] digest = Secrets.digest(token);
        var candidate = links.findUnexpired(digest, clock.instant()).orElseThrow(InvalidLink::new);
        limits.lockAddress(candidate.email().key());
        var link = links.findUnexpired(digest, clock.instant()).orElseThrow(InvalidLink::new);

        accounts.replacePassword(link.accountId(), passwords.hash(password));
        sessions.deleteForAccount(link.accountId());
        links.deleteForAccount(link.accountId());
        mail.passwordResetConfirmation(link.email());
    }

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
}
