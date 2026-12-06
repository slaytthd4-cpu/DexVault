-- À appliquer avec le propriétaire de myvault_v2.
-- L'Aventure MyVault : sauvegarde en ligne de la partie (docs/AVENTURE.md, étape 2).
--
-- - Une ligne par joueur : équipe, boîte PC, Sac, Pokédex et avancement,
--   rangés dans un seul document JSON vérifié par le serveur (server/adventure.cjs).
-- - Seul le joueur lit et modifie sa partie. C'est le serveur qui calcule
--   l'expérience et les récompenses, jamais le téléphone.
-- - Aucune donnée existante n'est modifiée. La partie est supprimée avec le
--   compte. Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;
CREATE TABLE myvault.adventures (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object' AND pg_column_size(state) < 300000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE myvault.adventures ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.adventures FORCE ROW LEVEL SECURITY;
CREATE POLICY adventure_own ON myvault.adventures FOR ALL
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());

DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.adventures FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.adventures FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.adventures TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (13);
COMMIT;
