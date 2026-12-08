CREATE TABLE accounts.sign_in_attempt (
    scope integer NOT NULL,
    subject bytea NOT NULL,
    attempted_at timestamptz NOT NULL
);

CREATE INDEX sign_in_attempt_subject ON accounts.sign_in_attempt (scope, subject, attempted_at);
CREATE INDEX sign_in_attempt_expiry ON accounts.sign_in_attempt (attempted_at);
