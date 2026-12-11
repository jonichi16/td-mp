package app.tandaan.tracking.internal;

import app.tandaan.accounts.access.AccountAccess;
import java.util.Map;
import org.springframework.boot.test.context.TestComponent;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@TestComponent
@RestController
public class AccountAccessTestController {
    private final AccountAccess accounts;

    AccountAccessTestController(AccountAccess accounts) {
        this.accounts = accounts;
    }

    @GetMapping("/api/test/tracking-account")
    Map<String, String> currentAccount() {
        var account = accounts.requireReadyAccount();
        return Map.of("accountId", account.accountId().toString(), "timeZone", account.timeZone().getId());
    }
}
