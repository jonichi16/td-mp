package app.tandaan.accounts.internal.application;

import java.net.URI;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Component
class VerificationMail {
    private static final Logger log = LoggerFactory.getLogger(VerificationMail.class);

    private final JavaMailSender sender;
    private final Executor executor;
    private final URI origin;
    private final String from;

    VerificationMail(JavaMailSender sender, @Qualifier("accountMailExecutor") Executor executor,
                     @Value("${tandaan.public-origin}") URI origin,
                     @Value("${tandaan.accounts.mail-from}") String from) {
        if (!"https".equals(origin.getScheme()) || origin.getHost() == null || origin.getUserInfo() != null
                || origin.getQuery() != null || origin.getFragment() != null
                || (!origin.getPath().isEmpty() && !"/".equals(origin.getPath()))) {
            throw new IllegalArgumentException("tandaan.public-origin must be an HTTPS origin");
        }
        this.sender = sender;
        this.executor = executor;
        this.origin = origin;
        this.from = from;
    }

    void sendAfterCommit(EmailAddress email, String token) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                try {
                    executor.execute(() -> send(email, token));
                } catch (RejectedExecutionException exception) {
                    log.warn("Could not queue account verification email");
                }
            }
        });
    }

    private void send(EmailAddress email, String token) {
        var message = new SimpleMailMessage();
        message.setTo(email.value());
        message.setFrom(from);
        message.setSubject("Verify your Tandaan email address");
        message.setText("""
            Open this link to choose a password and create your Tandaan Account.

            %s

            The link expires in 24 hours. If you did not request it, you can ignore this email.
            """.formatted(origin.resolve("/verify-email#" + token)));
        try {
            sender.send(message);
        } catch (MailException exception) {
            log.warn("Could not deliver account verification email");
        }
    }
}
