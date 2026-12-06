-- A appliquer avec le propriétaire de myvault_v2.
BEGIN;
CREATE TABLE myvault.collection_snapshots (
  owner_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object')
);
ALTER TABLE myvault.collection_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.collection_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON myvault.collection_snapshots
  USING (owner_id = myvault.current_user_id())
  WITH CHECK (owner_id = myvault.current_user_id());
REVOKE ALL ON myvault.collection_snapshots FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.current_user_id() TO myvault_authapp;
GRANT SELECT, INSERT, UPDATE ON myvault.collection_snapshots TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (3);
COMMIT;
