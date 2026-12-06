-- À appliquer avec le propriétaire de myvault_v2.
-- Historique de la valeur : un point par compte et par jour (valeur estimée,
-- exemplaires), enregistré par le serveur. Même protection que les collections :
-- sécurité par ligne forcée, chaque compte ne voit que ses propres points ; le
-- propriétaire peut les lire pour la sauvegarde. Supprimé avec le compte.
BEGIN;
CREATE TABLE myvault.value_history (
  owner_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  day date NOT NULL,
  value_cents bigint NOT NULL CHECK (value_cents >= 0),
  copies integer NOT NULL CHECK (copies >= 0),
  valued integer NOT NULL CHECK (valued >= 0),
  unvalued integer NOT NULL CHECK (unvalued >= 0),
  prices_date text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, day)
);
ALTER TABLE myvault.value_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.value_history FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON myvault.value_history
  USING (owner_id = myvault.current_user_id())
  WITH CHECK (owner_id = myvault.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.value_history FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.value_history FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.value_history TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (6);
COMMIT;
