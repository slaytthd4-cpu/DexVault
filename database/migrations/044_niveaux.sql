-- À appliquer avec le propriétaire de la base.
-- Niveaux des joueurs (demande d'Evan, 12-13 décembre 2026).
-- L'XP vient des objectifs du jour : 3 par jour (2 côté collection, 1 dans
-- l'Espace Commu), nouveaux à minuit (heure de Paris), + un bonus quand les
-- 3 sont réussis. L'XP gagnée reste acquise : le niveau ne baisse jamais.
-- Tous les 5 niveaux : un nouveau badge de niveau et un booster de thème
-- (myvault.boosters, raison « niveau-5 », « niveau-10 »…).
-- Calculs et choix des objectifs : server/levels.cjs.
-- Aucune donnée existante n'est modifiée.
BEGIN;

CREATE TABLE myvault.player_xp (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE,
  xp integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Une ligne par objectif du jour ; « bonus » = les 3 objectifs réussis.
CREATE TABLE myvault.daily_objectives (
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  day date NOT NULL,
  kind text NOT NULL CHECK (kind ~ '^[a-z-]{1,20}$'),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 9),
  target integer NOT NULL CHECK (target BETWEEN 1 AND 100),
  xp integer NOT NULL CHECK (xp BETWEEN 0 AND 500),
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND target),
  done_at timestamptz,
  PRIMARY KEY (user_id, day, kind),
  CHECK ((done_at IS NULL) = (progress < target))
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['player_xp', 'daily_objectives'] LOOP
    EXECUTE format('ALTER TABLE myvault.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE myvault.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY account_isolation ON myvault.%I USING (user_id = myvault.current_user_id()) WITH CHECK (user_id = myvault.current_user_id())', t);
    EXECUTE format('CREATE POLICY backup_read ON myvault.%I FOR SELECT TO %I USING (true)', t, current_user);
    EXECUTE format('REVOKE ALL ON myvault.%I FROM PUBLIC', t);
  END LOOP;
END;
$$;
-- Écrits en toutes lettres : la remise des droits de la beta les rejoue.
GRANT SELECT, INSERT, UPDATE ON myvault.player_xp TO myvault_authapp;
GRANT SELECT, INSERT, UPDATE ON myvault.daily_objectives TO myvault_authapp;

-- XP d'un autre joueur, pour la pastille de niveau de son profil : seulement
-- si son profil est visible pour le joueur connecté.
CREATE FUNCTION myvault.player_xp_of(target uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT CASE WHEN myvault.profile_visible(target)
    THEN COALESCE((SELECT xp FROM myvault.player_xp WHERE user_id = target), 0)
  END
$$;

-- Ce que le joueur connecté a fait aujourd'hui (heure de Paris) dans
-- l'Espace Commu : objectifs vérifiés par le serveur.
CREATE FUNCTION myvault.level_commu_today()
RETURNS TABLE (posts integer, replies integer, votes integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH day AS (
    SELECT (date_trunc('day', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris') AS since
  )
  SELECT
    (SELECT count(*)::integer FROM myvault.posts, day
      WHERE author_id = myvault.current_user_id() AND created_at >= day.since),
    (SELECT count(*)::integer FROM myvault.post_replies, day
      WHERE author_id = myvault.current_user_id() AND created_at >= day.since),
    (SELECT count(*)::integer FROM myvault.legit_votes, day
      WHERE user_id = myvault.current_user_id() AND created_at >= day.since)
  WHERE myvault.current_user_id() IS NOT NULL
$$;

REVOKE ALL ON FUNCTION myvault.player_xp_of(uuid), myvault.level_commu_today() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.player_xp_of(uuid), myvault.level_commu_today() TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (44);
COMMIT;
