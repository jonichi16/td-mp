CREATE TABLE tracking.time_entry_add_receipt (
    account_id uuid REFERENCES tracking.account_lock (account_id),
    action_id uuid,
    -- Retain the receipt after the Time Entry is deleted.
    time_entry_id uuid NOT NULL,
    PRIMARY KEY (account_id, action_id)
);
