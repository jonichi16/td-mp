package app.tandaan.accounts.access;

import java.time.ZoneId;
import java.util.UUID;

public interface AccountAccess {
    /**
     * Resolves the Account for the current authenticated request.
     *
     * @throws AuthenticationRequired when the browser has no active Account session
     * @throws SetupRequired when the Account has no saved time zone
     */
    ReadyAccount requireReadyAccount();

    /**
     * Reads the current Account's saved time zone and holds it stable until the caller's transaction ends.
     * Call in a write transaction when accepting a change that depends on the saved time zone.
     */
    ZoneId lockSavedTimeZone();

    record ReadyAccount(UUID accountId, ZoneId timeZone) {}

    final class AuthenticationRequired extends RuntimeException {}

    final class SetupRequired extends RuntimeException {}
}
