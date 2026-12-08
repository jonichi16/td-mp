CREATE TABLE accounts.account (
    id uuid PRIMARY KEY,
    email text NOT NULL,
    email_key text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    time_zone text
);

CREATE TABLE accounts.browser_session (
    digest bytea PRIMARY KEY,
    account_id uuid REFERENCES accounts.account (id),
    csrf_secret text NOT NULL,
    idle_until timestamptz NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE INDEX browser_session_account ON accounts.browser_session (account_id);
CREATE INDEX browser_session_idle_until ON accounts.browser_session (idle_until);
