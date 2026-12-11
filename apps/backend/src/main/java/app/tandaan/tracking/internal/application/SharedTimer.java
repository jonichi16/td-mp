package app.tandaan.tracking.internal.application;

import app.tandaan.accounts.access.AccountAccess;
import app.tandaan.tracking.internal.persistence.TimeEntryRecords;
import app.tandaan.tracking.internal.persistence.TimerRecords;
import app.tandaan.tracking.internal.persistence.TimerRecords.CurrentTimer;
import app.tandaan.tracking.internal.persistence.TimerRecords.TimerStart;
import app.tandaan.tracking.internal.persistence.TimerRecords.StoppedTimer;
import app.tandaan.tracking.internal.persistence.TrackingWrites;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SharedTimer {
    private final AccountAccess accounts;
    private final TimerRecords timers;

    private final TrackingWrites writes;
    private final TimeEntryRecords entries;

    SharedTimer(AccountAccess accounts, TimerRecords timers, TrackingWrites writes, TimeEntryRecords entries) {
        this.accounts = accounts;
        this.timers = timers;
        this.writes = writes;
        this.entries = entries;
    }

    public CurrentTimer current() {
        return timers.current(accounts.requireReadyAccount().accountId());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public TimerStart start(UUID actionId) {
        UUID accountId = accounts.requireReadyAccount().accountId();
        writes.lockAccount(accountId);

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
        writes.lockAccount(accountId);

        var run = timers.findRun(accountId, timerId).orElseThrow(TimerNotFound::new);
        if (run.stoppedAt() != null) {
            return new StoppedTimer(timerId, run.startedAt(), run.stoppedAt(), run.timeEntryId());
        }

        var acceptedAt = writes.acceptanceTime();
        if (!acceptedAt.isAfter(run.startedAt())) {
            throw new RetryableClock();
        }

        var stopped = new StoppedTimer(timerId, run.startedAt(), acceptedAt, UUID.randomUUID());
        timers.completeRun(accountId, stopped);
        entries.insert(accountId, stopped.timeEntryId(), stopped.startedAt(), stopped.stoppedAt(), null);
        return stopped;
    }

    private TimerStart startNewTimer(UUID accountId) {
        var acceptedAt = writes.acceptanceTime();
        if (entries.hasEntryEndingAfter(accountId, acceptedAt)) {
            throw new RetryableClock();
        }

        var running = new TimerStart(UUID.randomUUID(), acceptedAt);
        timers.insertTimer(accountId, running);
        return running;
    }

    public static final class RetryableClock extends RuntimeException {}

    public static final class TimerNotFound extends RuntimeException {}
}
