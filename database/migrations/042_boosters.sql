-- À appliquer avec le propriétaire de la base.
-- Boosters de thème (demande d'Evan du 12 décembre 2026) : un booster se
-- reçoit (pour l'instant un cadeau de bienvenue, plus tard tous les 5
-- niveaux) et s'ouvre dans l'appli pour révéler un thème, c'est-à-dire un
-- fond d'écran jour et nuit pour toute l'appli.
-- Une ligne par booster reçu : `reason` dit pourquoi (« bienvenue »,
-- « niveau-5 »…) et empêche d'en recevoir deux pour la même raison ; `theme`
-- reste vide tant qu'il n'est pas ouvert. Le serveur tire le thème au hasard
-- parmi ceux que le joueur n'a pas encore (server/boosters.cjs).
-- Aucune donnée existante n'est modifiée.
BEGIN;

CREATE TABLE myvault.boosters (
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason ~ '^[a-z0-9-]{1,40}$'),
  theme text CHECK (theme ~ '^[a-z0-9-]{1,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  PRIMARY KEY (user_id, reason),
  CHECK ((theme IS NULL) = (opened_at IS NULL))
);
-- Jamais deux fois le même thème pour un joueur.
CREATE UNIQUE INDEX boosters_theme_once ON myvault.boosters(user_id, theme)
  WHERE theme IS NOT NULL;
ALTER TABLE myvault.boosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.boosters FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON myvault.boosters
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.boosters FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.boosters FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON myvault.boosters TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (42);
COMMIT;
