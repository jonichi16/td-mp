package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.EmailRequestLimits;
import app.tandaan.accounts.internal.persistence.PasswordResetLinks;
import app.tandaan.accounts.internal.persistence.VerificationLinks;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EmailLinkRequests {
    private static final Duration VERIFICATION_LIFETIME = Duration.ofHours(24);
    private static final Duration PASSWORD_RESET_LIFETIME = Duration.ofMinutes(30);

    private final Clock clock;
    private final EmailRequestLimits limits;
    private final VerificationLinks verificationLinks;
    private final PasswordResetLinks resetLinks;
    private final AccountMail mail;

    EmailLinkRequests(Clock clock, EmailRequestLimits limits, VerificationLinks verificationLinks,
                      PasswordResetLinks resetLinks, AccountMail mail) {
        this.clock = clock;
        this.limits = limits;
        this.verificationLinks = verificationLinks;
        this.resetLinks = resetLinks;
        this.mail = mail;
    }

    @Transactional
    public boolean requestVerification(EmailAddress email, String clientIp) {
        return request(email, limits.allowVerificationIp(clientIp, clock.instant()), VERIFICATION_LIFETIME,
            (token, expiresAt, canSend) -> verificationLinks.issue(email, token, expiresAt, canSend),
            mail::verificationLink);
    }

    @Transactional
    public boolean requestPasswordReset(EmailAddress email, String clientIp) {
        return request(email, limits.allowPasswordResetIp(clientIp, clock.instant()), PASSWORD_RESET_LIFETIME,
            (token, expiresAt, canSend) -> resetLinks.issue(email.key(), token, expiresAt, canSend),
            mail::passwordResetLink);
    }

    private boolean request(EmailAddress email, boolean allowedIp, Duration lifetime, IssueLink issue, SendLink send) {
        if (!allowedIp) {
            return false;
        }
        String key = email.key();
        limits.lockAddress(key);
        Instant now = clock.instant();
        // Use the same database round trips regardless of whether the address can receive this link.
        boolean canSend = limits.canSendToAddress(key, now);
        String token = Secrets.randomToken();
        var recipient = issue.issue(token, now.plus(lifetime), canSend);
        limits.recordAddressEmail(key, now, recipient.isPresent());
        recipient.ifPresent(address -> send.send(address, token, lifetime));
        return true;
    }

    @FunctionalInterface
    private interface IssueLink {
        Optional<EmailAddress> issue(String token, Instant expiresAt, boolean canSend);
    }

    @FunctionalInterface
    private interface SendLink {
        void send(EmailAddress recipient, String token, Duration lifetime);
    }
}
