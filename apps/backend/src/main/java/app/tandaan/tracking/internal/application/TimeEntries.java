package app.tandaan.tracking.internal.application;

import app.tandaan.accounts.access.AccountAccess;
import app.tandaan.tracking.internal.persistence.TimeEntryRecords;
import app.tandaan.tracking.internal.persistence.TimeEntryRecords.StoredEntry;
import java.time.Instant;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class TimeEntries {
    private final AccountAccess accounts;
    private final TimeEntryRecords entries;

    TimeEntries(AccountAccess accounts, TimeEntryRecords entries) {
        this.accounts = accounts;
        this.entries = entries;
    }

    public TimeEntry read(UUID entryId) {
        return entries.find(accounts.requireReadyAccount().accountId(), entryId)
            .map(TimeEntry::from)
            .orElseThrow(EntryNotFound::new);
    }

    public record TimeEntry(UUID entryId, Instant startAt, Instant endAt, String description, String etag) {
        static TimeEntry from(StoredEntry entry) {
            return new TimeEntry(entry.entryId(), entry.startAt(), entry.endAt(), entry.description(),
                "\"" + entry.version() + "\"");
        }
    }

    public static final class EntryNotFound extends RuntimeException {}
}
