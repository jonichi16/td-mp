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
    private final Set<String> blocklist;

    AccountPasswords() throws IOException {
        var resource = new ClassPathResource("password-blocklist/common-passwords.txt.gz");
        try (var input = resource.getInputStream();
             var gzip = new GZIPInputStream(input);
             var reader = new BufferedReader(new InputStreamReader(gzip, StandardCharsets.UTF_8))) {
            blocklist = reader.lines().collect(Collectors.toUnmodifiableSet());
        }
    }

    public Rejection reject(String password) {
        if (password == null || password.codePointCount(0, password.length()) < 15
                || password.codePointCount(0, password.length()) > 128
                || password.codePoints().anyMatch(codePoint -> Character.getType(codePoint) == Character.SURROGATE)) {
            return Rejection.LENGTH;
        }
        return blocklist.contains(password.toLowerCase(Locale.ROOT)) ? Rejection.BLOCKED : null;
    }

    String hash(String password) {
        return encoder.encode(password);
    }

    public enum Rejection {
        LENGTH,
        BLOCKED
    }
}
