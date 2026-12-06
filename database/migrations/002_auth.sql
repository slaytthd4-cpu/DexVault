-- Authentification : à appliquer après 001_initial.sql, par le propriétaire.
BEGIN;
CREATE SCHEMA myvault_auth;
REVOKE ALL ON SCHEMA myvault_auth FROM PUBLIC;
CREATE TABLE myvault_auth.sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  idle_expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON myvault_auth.sessions(user_id);
CREATE INDEX sessions_expiry_idx ON myvault_auth.sessions(expires_at);
CREATE TABLE myvault_auth.tokens (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tokens_user_idx ON myvault_auth.tokens(user_id, purpose);
CREATE TABLE myvault_auth.rate_limits (
  bucket text PRIMARY KEY,
  hits integer NOT NULL CHECK (hits > 0),
  expires_at timestamptz NOT NULL
);
CREATE INDEX rate_limits_expiry_idx ON myvault_auth.rate_limits(expires_at);
REVOKE ALL ON ALL TABLES IN SCHEMA myvault_auth FROM PUBLIC;
INSERT INTO myvault.schema_migrations(version) VALUES (2);
COMMIT;
