package app.tandaan.tracking.internal.application;

import app.tandaan.accounts.access.AccountAccess;
import app.tandaan.tracking.internal.persistence.TimerRecords;
import app.tandaan.tracking.internal.persistence.TimerRecords.CurrentTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.RunningTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.StoppedTimer;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SharedTimer {
    private final AccountAccess accounts;
    private final TimerRecords timers;

    SharedTimer(AccountAccess accounts, TimerRecords timers) {
        this.accounts = accounts;
        this.timers = timers;
    }

    public CurrentTimer current() {
        return timers.current(accounts.requireReadyAccount().accountId());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public RunningTimer start(UUID actionId) {
        UUID accountId = accounts.requireReadyAccount().accountId();
        timers.lockAccount(accountId);

        var receipt = timers.findStartReceipt(accountId, actionId);
        if (receipt.isPresent()) {
            return receipt.get();
        }

        var running = timers.findRunning(accountId).orElseGet(() -> startNewTimer(accountId));
        timers.saveStartReceipt(accountId, actionId, running.timerId());
        return running;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public StoppedTimer stop(UUID timerId) {
        UUID accountId = accounts.requireReadyAccount().accountId();
        timers.lockAccount(accountId);

        var run = timers.findRun(accountId, timerId).orElseThrow(TimerNotFound::new);
        if (run.stoppedAt() != null) {
            return new StoppedTimer(timerId, run.startedAt(), run.stoppedAt(), run.timeEntryId());
        }

        var acceptedAt = timers.acceptanceTime();
        if (!acceptedAt.isAfter(run.startedAt())) {
            throw new RetryableClock();
        }

        var stopped = new StoppedTimer(timerId, run.startedAt(), acceptedAt, UUID.randomUUID());
        timers.complete(accountId, stopped);
        return stopped;
    }

    private RunningTimer startNewTimer(UUID accountId) {
        var acceptedAt = timers.acceptanceTime();
        if (timers.hasEntryEndingAfter(accountId, acceptedAt)) {
            throw new RetryableClock();
        }

        var running = new RunningTimer(UUID.randomUUID(), acceptedAt);
        timers.insertTimer(accountId, running);
        return running;
    }

    public static final class RetryableClock extends RuntimeException {}

    public static final class TimerNotFound extends RuntimeException {}
}
