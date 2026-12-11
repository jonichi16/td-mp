CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE tracking.account_lock (
    account_id uuid PRIMARY KEY REFERENCES accounts.account (id)
);

CREATE TABLE tracking.timer_run (
    account_id uuid REFERENCES tracking.account_lock (account_id),
    timer_id uuid,
    started_at timestamptz NOT NULL,
    stopped_at timestamptz,
    -- The completion remains available for replay after its Time Entry is deleted.
    time_entry_id uuid,
    PRIMARY KEY (account_id, timer_id),
    CHECK (
        (stopped_at IS NULL AND time_entry_id IS NULL)
        OR (stopped_at IS NOT NULL AND stopped_at > started_at AND time_entry_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX timer_run_one_running_per_account
    ON tracking.timer_run (account_id) WHERE stopped_at IS NULL;

CREATE TABLE tracking.timer_start_receipt (
    account_id uuid,
    action_id uuid,
    timer_id uuid NOT NULL,
    PRIMARY KEY (account_id, action_id),
    FOREIGN KEY (account_id, timer_id) REFERENCES tracking.timer_run (account_id, timer_id)
);

CREATE TABLE tracking.time_entry (
    account_id uuid REFERENCES tracking.account_lock (account_id),
    entry_id uuid,
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL,
    description text,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    PRIMARY KEY (account_id, entry_id),
    CHECK (start_at < end_at),
    EXCLUDE USING gist (account_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
);

CREATE INDEX time_entry_by_account_and_end ON tracking.time_entry (account_id, end_at);
