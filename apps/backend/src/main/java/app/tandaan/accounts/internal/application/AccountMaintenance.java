package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.BrowserSessions;
import app.tandaan.accounts.internal.persistence.EmailRequestLimits;
import app.tandaan.accounts.internal.persistence.PasswordResetLinks;
import app.tandaan.accounts.internal.persistence.SignInLimits;
import app.tandaan.accounts.internal.persistence.VerificationLinks;
import java.time.Clock;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
class AccountMaintenance {
    private final Clock clock;
    private final BrowserSessions sessions;
    private final EmailRequestLimits limits;
    private final VerificationLinks links;
    private final PasswordResetLinks resetLinks;
    private final SignInLimits signInLimits;

    AccountMaintenance(Clock clock, BrowserSessions sessions, EmailRequestLimits limits, VerificationLinks links,
                       PasswordResetLinks resetLinks, SignInLimits signInLimits) {
        this.clock = clock;
        this.sessions = sessions;
        this.limits = limits;
        this.links = links;
        this.resetLinks = resetLinks;
        this.signInLimits = signInLimits;
    }

    @Scheduled(fixedDelayString = "1h", initialDelayString = "1h")
    void removeExpiredData() {
        var now = clock.instant();
        sessions.purgeExpired(now);
        links.purgeExpired(now);
        resetLinks.purgeExpired(now);
        limits.purgeExpired(now);
        signInLimits.purgeExpired(now);
    }
}
