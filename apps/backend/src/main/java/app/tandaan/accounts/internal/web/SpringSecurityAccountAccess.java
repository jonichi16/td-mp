package app.tandaan.accounts.internal.web;

import app.tandaan.accounts.access.AccountAccess;
import java.time.ZoneId;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component
class SpringSecurityAccountAccess implements AccountAccess {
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
}
