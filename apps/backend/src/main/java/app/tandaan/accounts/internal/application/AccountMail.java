package app.tandaan.accounts.internal.application;

import java.net.URI;
import java.time.Duration;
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
class AccountMail {
    private static final Logger log = LoggerFactory.getLogger(AccountMail.class);

    private final JavaMailSender sender;
    private final Executor executor;
    private final URI origin;
    private final String from;

    AccountMail(JavaMailSender sender, @Qualifier("accountMailExecutor") Executor executor,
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

    void verificationLink(EmailAddress email, String token, Duration lifetime) {
        sendAfterCommit(email, "Verify your Tandaan email address", """
            Open this link to choose a password and create your Tandaan Account.

            %s

            The link expires in %d hours. If you did not request it, you can ignore this email.
            """.formatted(origin.resolve("/verify-email#" + token), lifetime.toHours()));
    }

    void passwordResetLink(EmailAddress email, String token, Duration lifetime) {
        sendAfterCommit(email, "Reset your Tandaan password", """
            Open this link to reset your Tandaan password.

            %s

            The link expires in %d minutes. If you did not request it, you can ignore this email.
            """.formatted(origin.resolve("/reset-password#" + token), lifetime.toMinutes()));
    }

    void passwordResetConfirmation(EmailAddress email) {
        sendAfterCommit(email, "Your Tandaan password was reset", """
            Your Tandaan password was reset. Sign in again with your new password.

            If you did not make this change, request a new reset link through Tandaan.
            """);
    }

    private void sendAfterCommit(EmailAddress email, String subject, String body) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                try {
                    executor.execute(() -> send(email, subject, body));
                } catch (RejectedExecutionException exception) {
                    log.warn("Could not queue account email");
                }
            }
        });
    }

    private void send(EmailAddress email, String subject, String body) {
        var message = new SimpleMailMessage();
        message.setTo(email.value());
        message.setFrom(from);
        message.setSubject(subject);
        message.setText(body);
        try {
            sender.send(message);
        } catch (MailException exception) {
            log.warn("Could not deliver account email");
        }
    }
}
