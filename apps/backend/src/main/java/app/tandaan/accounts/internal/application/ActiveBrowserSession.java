package app.tandaan.accounts.internal.application;

import java.util.UUID;

public record ActiveBrowserSession(byte[] digest, String csrfSecret, UUID accountId, String email, String timeZone) {}
