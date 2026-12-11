package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.access.AccountAccess;
import app.tandaan.accounts.internal.persistence.Accounts;
import java.time.ZoneId;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Component
class SpringSecurityAccountAccess implements AccountAccess {
    private final Accounts accounts;

    SpringSecurityAccountAccess(Accounts accounts) {
        this.accounts = accounts;
    }

    @Override
    public ReadyAccount requireReadyAccount() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !authentication.isAuthenticated()
            || !(authentication.getPrincipal() instanceof BrowserSessionFilter.AuthenticatedAccount account)) {
            throw new AuthenticationRequired();
        }
        if (account.timeZone() == null) {
            throw new SetupRequired();
        }
        return new ReadyAccount(account.id(), ZoneId.of(account.timeZone()));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public ZoneId lockSavedTimeZone() {
        return accounts.lockTimeZone(requireReadyAccount().accountId())
            .map(ZoneId::of)
            .orElseThrow(SetupRequired::new);
    }
}
