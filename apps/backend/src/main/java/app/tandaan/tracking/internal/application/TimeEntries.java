package app.tandaan.tracking.internal.application;

import app.tandaan.accounts.access.AccountAccess;
import app.tandaan.tracking.internal.persistence.TimeEntryRecords;
import app.tandaan.tracking.internal.persistence.TimeEntryRecords.StoredEntry;
import app.tandaan.tracking.internal.persistence.TimerRecords;
import app.tandaan.tracking.internal.persistence.TimerRecords.TimerStart;
import app.tandaan.tracking.internal.persistence.TrackingWrites;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TimeEntries {
    private static final Pattern LOCAL_DATE_TIME = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}");
    private final AccountAccess accounts;
    private final TimeEntryRecords entries;

    private final TimerRecords timers;
    private final TrackingWrites writes;

    TimeEntries(AccountAccess accounts, TimeEntryRecords entries, TimerRecords timers, TrackingWrites writes) {
        this.accounts = accounts;
        this.entries = entries;
        this.timers = timers;
        this.writes = writes;
    }

    public TimeEntry read(UUID entryId) {
        return entries.find(accounts.requireReadyAccount().accountId(), entryId)
            .map(TimeEntry::from)
            .orElseThrow(EntryNotFound::new);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public AddReceipt add(UUID actionId, Supplier<ManualEntry> input) {
        UUID accountId = accounts.requireReadyAccount().accountId();
        writes.lockAccount(accountId);

        var receipt = entries.findAddReceipt(accountId, actionId);
        if (receipt.isPresent()) {
            return new AddReceipt(receipt.get());
        }

        var draft = input.get();
        var zone = requireSavedTimeZone(draft.timeZone());

        var errors = new ArrayList<FieldError>();
        var start = resolve(draft.start(), zone, "/start", errors);
        var end = resolve(draft.end(), zone, "/end", errors);
        if (!errors.isEmpty()) {
            throw new ValidationFailed(List.copyOf(errors));
        }

        checkInterval(accountId, start, end, null);
        UUID entryId = UUID.randomUUID();
        entries.insert(accountId, entryId, start, end, draft.description());
        entries.saveAddReceipt(accountId, actionId, entryId);
        return new AddReceipt(entryId);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public TimeEntry edit(UUID entryId, Supplier<String> expectedTag, Supplier<EntryChanges> input) {
        UUID accountId = accounts.requireReadyAccount().accountId();
        String tag = expectedTag.get();
        writes.lockAccount(accountId);
        var entry = requireVersion(accountId, entryId, tag);

        var draft = input.get();
        var start = entry.startAt();
        var end = entry.endAt();
        var times = draft.endpoints();
        if (times != null) {
            var zone = requireSavedTimeZone(times.timeZone());
            var errors = new ArrayList<FieldError>();
            if (times.start() != null) {
                start = resolve(times.start(), zone, "/start", errors);
            }
            if (times.end() != null) {
                end = resolve(times.end(), zone, "/end", errors);
            }
            if (!errors.isEmpty()) {
                throw new ValidationFailed(List.copyOf(errors));
            }
            if (!start.equals(entry.startAt()) || !end.equals(entry.endAt())) {
                checkInterval(accountId, start, end, entryId);
            }
        }

        String description = draft.replaceDescription() ? draft.description() : entry.description();
        return TimeEntry.from(entries.update(accountId, entryId, start, end, description));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void delete(UUID entryId, Supplier<String> expectedTag) {
        UUID accountId = accounts.requireReadyAccount().accountId();
        String tag = expectedTag.get();
        writes.lockAccount(accountId);

        requireVersion(accountId, entryId, tag);
        entries.delete(accountId, entryId);
    }

    private StoredEntry requireVersion(UUID accountId, UUID entryId, String tag) {
        var entry = entries.find(accountId, entryId).orElseThrow(EntryNotFound::new);
        if (!tag.equals(versionTag(entry.version()))) {
            throw new StaleEntry();
        }
        return entry;
    }

    private ZoneId requireSavedTimeZone(String timeZone) {
        var savedZone = accounts.lockSavedTimeZone();
        if (!savedZone.getId().equals(timeZone)) {
            throw new TimeZoneChanged(savedZone.getId());
        }
        return savedZone;
    }

    private void checkInterval(UUID accountId, Instant start, Instant end, UUID excludedEntry) {
        if (!start.isBefore(end)) {
            throw new ValidationFailed(List.of(new FieldError("/end", "end-not-after-start", "End must be after start.")));
        }
        if (end.isAfter(writes.acceptanceTime())) {
            throw new ValidationFailed(List.of(new FieldError("/end", "future-end", "End must be at or before the current time.")));
        }

        timers.findRunning(accountId).filter(timer -> end.isAfter(timer.startedAt())).ifPresent(timer -> {
            throw new RunningTimerConflict(timer);
        });
        entries.findOverlap(accountId, start, end, excludedEntry).ifPresent(entry -> {
            throw new EntryOverlap(new ConflictingEntry(entry.entryId(), entry.startAt(), entry.endAt()));
        });
    }

    private static Instant resolve(Endpoint endpoint, ZoneId zone, String pointer, List<FieldError> errors) {
        LocalDateTime local;
        try {
            local = LocalDateTime.parse(endpoint.localDateTime());
        } catch (DateTimeParseException invalid) {
            errors.add(new FieldError(pointer, "invalid-local-time", "Enter a valid date and time to the second."));
            return null;
        }
        if (!LOCAL_DATE_TIME.matcher(endpoint.localDateTime()).matches() || local.getYear() < 1) {
            errors.add(new FieldError(pointer, "invalid-local-time", "Enter a valid date and time to the second."));
            return null;
        }

        var offsets = zone.getRules().getValidOffsets(local);
        if (offsets.isEmpty()) {
            errors.add(new FieldError(pointer, "skipped-local-time", "This time was skipped in the saved time zone."));
            return null;
        }

        if (endpoint.offset() == null && offsets.size() == 1) {
            return local.toInstant(offsets.getFirst());
        }

        for (var offset : offsets) {
            if (offsetName(offset).equals(endpoint.offset())) {
                return local.toInstant(offset);
            }
        }

        if (offsets.size() > 1) {
            errors.add(new FieldError(pointer, "repeated-local-time", "Choose an occurrence for this repeated time.",
                offsets.stream().map(TimeEntries::offsetName).toList()));
        } else {
            errors.add(new FieldError(pointer, "invalid-offset", "The offset does not apply at this time in the saved time zone."));
        }
        return null;
    }

    private static String offsetName(ZoneOffset offset) {
        return offset.equals(ZoneOffset.UTC) ? "+00:00" : offset.getId();
    }

    public record ManualEntry(String timeZone, Endpoint start, Endpoint end, String description) {}

    public record EntryChanges(EndpointChanges endpoints, boolean replaceDescription, String description) {}

    public record EndpointChanges(String timeZone, Endpoint start, Endpoint end) {
        public EndpointChanges {
            Objects.requireNonNull(timeZone);
            if (start == null && end == null) {
                throw new IllegalArgumentException("An endpoint change must include a start or end.");
            }
        }
    }

    public record Endpoint(String localDateTime, String offset) {}

    public record AddReceipt(UUID timeEntryId) {}

    public record ConflictingEntry(UUID entryId, Instant startAt, Instant endAt) {}

    public record FieldError(String pointer, String code, String detail,
                             @JsonInclude(JsonInclude.Include.NON_NULL) List<String> offsetChoices) {
        private FieldError(String pointer, String code, String detail) {
            this(pointer, code, detail, null);
        }
    }

    public static final class TimeZoneChanged extends RuntimeException {
        public final String currentTimeZone;

        private TimeZoneChanged(String currentTimeZone) {
            this.currentTimeZone = currentTimeZone;
        }
    }

    public static final class ValidationFailed extends RuntimeException {
        public final List<FieldError> errors;

        private ValidationFailed(List<FieldError> errors) {
            this.errors = errors;
        }
    }

    public static final class RunningTimerConflict extends RuntimeException {
        public final TimerStart runningTimer;

        private RunningTimerConflict(TimerStart runningTimer) {
            this.runningTimer = runningTimer;
        }
    }

    public static final class EntryOverlap extends RuntimeException {
        public final ConflictingEntry timeEntry;

        private EntryOverlap(ConflictingEntry timeEntry) {
            this.timeEntry = timeEntry;
        }
    }

    private static String versionTag(long version) {
        return "\"" + version + "\"";
    }

    public record TimeEntry(UUID entryId, Instant startAt, Instant endAt, String description, String etag) {
        static TimeEntry from(StoredEntry entry) {
            return new TimeEntry(entry.entryId(), entry.startAt(), entry.endAt(), entry.description(),
                versionTag(entry.version()));
        }
    }

    public static final class EntryNotFound extends RuntimeException {}

    public static final class StaleEntry extends RuntimeException {}
}
