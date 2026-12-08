package app.tandaan.accounts.internal.application;

import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import java.util.Locale;

public record EmailAddress(String value) {
    public static EmailAddress parse(String input) {
        if (input == null) {
            return null;
        }
        String address = input.strip();
        if (address.length() > 254 || address.chars().anyMatch(Character::isISOControl)) {
            return null;
        }
        try {
            var parsed = new InternetAddress(address, true);
            parsed.validate();
            return address.equals(parsed.getAddress()) ? new EmailAddress(address) : null;
        } catch (AddressException exception) {
            return null;
        }
    }

    public String key() {
        return value.toLowerCase(Locale.ROOT);
    }
}
