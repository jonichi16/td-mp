CREATE TABLE accounts.password_reset_link (
    digest bytea PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES accounts.account (id),
    expires_at timestamptz NOT NULL
);

CREATE INDEX password_reset_link_account ON accounts.password_reset_link (account_id);
CREATE INDEX password_reset_link_expiry ON accounts.password_reset_link (expires_at);
