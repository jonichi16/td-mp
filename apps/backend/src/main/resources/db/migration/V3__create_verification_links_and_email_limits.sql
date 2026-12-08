CREATE TABLE accounts.verification_link (
    digest bytea PRIMARY KEY,
    email text NOT NULL,
    email_key text NOT NULL,
    expires_at timestamptz NOT NULL,
    invalidated boolean NOT NULL DEFAULT false
);

CREATE INDEX verification_link_email ON accounts.verification_link (email_key);
CREATE INDEX verification_link_expiry ON accounts.verification_link (expires_at);

CREATE TABLE accounts.email_request (
    scope integer NOT NULL,
    subject bytea NOT NULL,
    requested_at timestamptz NOT NULL
);

CREATE INDEX email_request_subject ON accounts.email_request (scope, subject, requested_at);
CREATE INDEX email_request_expiry ON accounts.email_request (requested_at);
