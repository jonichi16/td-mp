package app.tandaan.accounts.internal.application;

import app.tandaan.accounts.internal.persistence.BrowserSessions;
import app.tandaan.accounts.internal.persistence.EmailRequestLimits;
import app.tandaan.accounts.internal.persistence.VerificationLinks;
import java.time.Clock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
class AccountMaintenance {
    private final Clock clock;
    private final BrowserSessions sessions;
    private final EmailRequestLimits limits;
    private final VerificationLinks links;

    AccountMaintenance(Clock clock, BrowserSessions sessions, EmailRequestLimits limits, VerificationLinks links) {
        this.clock = clock;
        this.sessions = sessions;
        this.limits = limits;
        this.links = links;
    }

    @Bean(defaultCandidate = false)
    ThreadPoolTaskExecutor accountMailExecutor() {
        var executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(2);
        executor.setQueueCapacity(128);
        executor.setThreadNamePrefix("account-mail-");
        return executor;
    }

    @Scheduled(fixedDelayString = "1h", initialDelayString = "1h")
    void removeExpiredData() {
        var now = clock.instant();
        sessions.purgeExpired(now);
        links.purgeExpired(now);
        limits.purgeExpired(now);
    }
}
