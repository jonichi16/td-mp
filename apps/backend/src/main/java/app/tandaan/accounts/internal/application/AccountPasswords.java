package app.tandaan.accounts.internal.application;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.zip.GZIPInputStream;
import org.springframework.core.io.ClassPathResource;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.stereotype.Component;

@Component
public class AccountPasswords {
    private final Argon2PasswordEncoder encoder = new Argon2PasswordEncoder(16, 32, 1, 19 * 1024, 2);
    private final String dummyHash = encoder.encode(Secrets.randomToken());
    private final Set<String> blocklist;

    AccountPasswords() throws IOException {
        var resource = new ClassPathResource("password-blocklist/common-passwords.txt.gz");
        try (var input = resource.getInputStream();
             var gzip = new GZIPInputStream(input);
             var reader = new BufferedReader(new InputStreamReader(gzip, StandardCharsets.UTF_8))) {
            blocklist = reader.lines().collect(Collectors.toUnmodifiableSet());
        }
    }

    Rejection reject(String password) {
        if (!supported(password)) {
            return Rejection.LENGTH;
        }
        return blocklist.contains(password.toLowerCase(Locale.ROOT)) ? Rejection.BLOCKED : null;
    }

    String hash(String password) {
        return encoder.encode(password);
    }

    boolean matches(String password, String hash) {
        boolean supported = supported(password);
        // Run an equivalent Argon2 check for unknown addresses and unusable input.
        boolean matches = encoder.matches(supported ? password : "", hash == null ? dummyHash : hash);
        return supported && hash != null && matches;
    }

    private static boolean supported(String password) {
        if (password == null || password.length() > 256) {
            return false;
        }
        int length = password.codePointCount(0, password.length());
        return length >= 15 && length <= 128
            && password.codePoints().noneMatch(codePoint -> Character.getType(codePoint) == Character.SURROGATE);
    }

    public enum Rejection {
        LENGTH,
        BLOCKED
    }
}
