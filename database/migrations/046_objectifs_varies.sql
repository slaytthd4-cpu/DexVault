-- À appliquer avec le propriétaire de la base, après la 044 (niveaux).
-- Objectifs du jour plus variés (demande d'Evan, 16 décembre 2026 : « faut
-- donner envie à l'utilisateur de revenir chaque jour ») :
-- - série de jours : chaque jour (heure de Paris) où le joueur réussit au
--   moins un objectif, sa série monte ; un jour sans, elle repart à zéro.
--   Récompenses à 3, 7, 14 et 30 jours (puis tous les 30 jours), calculées
--   dans server/levels.cjs ;
-- - XP des badges de collection : une seule fois par badge (chaque niveau
--   d'un badge, chaque badge secret, chaque extension complétée), gardée
--   même si le badge est perdu ensuite. Seuls les badges gagnés à partir de
--   maintenant comptent : l'appli n'envoie que ceux qu'un enregistrement de
--   la collection vient de faire gagner ;
-- - nouveaux objectifs de l'Espace Commu comptés par le serveur : aimer des
--   publications, envoyer un message, proposer un échange, publier une
--   annonce au Marché (les « J'aime » ont leur date depuis la 023).
-- Aucune donnée existante n'est modifiée.
BEGIN;

ALTER TABLE myvault.player_xp
  ADD COLUMN streak integer NOT NULL DEFAULT 0 CHECK (streak >= 0),
  ADD COLUMN streak_day date,
  ADD COLUMN best_streak integer NOT NULL DEFAULT 0 CHECK (best_streak >= 0);

CREATE INDEX post_likes_user_day_idx ON myvault.post_likes (user_id, created_at);

-- Badges qui ont déjà rapporté de l'XP (clé : « f:collector:2 » = badge
-- Collectionneur niveau Or, « x:twins » = badge secret, « s:sv1 » =
-- extension complétée).
CREATE TABLE myvault.level_badges (
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (length(key) BETWEEN 3 AND 60),
  xp integer NOT NULL CHECK (xp BETWEEN 0 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
ALTER TABLE myvault.level_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.level_badges FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON myvault.level_badges
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.level_badges FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.level_badges FROM PUBLIC;
-- Écrit en toutes lettres : la remise des droits de la beta le rejoue.
GRANT SELECT, INSERT ON myvault.level_badges TO myvault_authapp;

-- Ce que le joueur connecté a fait aujourd'hui (heure de Paris) dans
-- l'Espace Commu : objectifs vérifiés par le serveur.
DROP FUNCTION myvault.level_commu_today();
CREATE FUNCTION myvault.level_commu_today()
RETURNS TABLE (
  posts integer, replies integer, votes integer, likes integer,
  messages integer, trades integer, listings integer
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH day AS (
    SELECT (date_trunc('day', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris') AS since
  ), me AS (SELECT myvault.current_user_id() AS id)
  SELECT
    (SELECT count(*)::integer FROM myvault.posts, day, me
      WHERE author_id = me.id AND created_at >= day.since),
    (SELECT count(*)::integer FROM myvault.post_replies, day, me
      WHERE author_id = me.id AND created_at >= day.since),
    (SELECT count(*)::integer FROM myvault.legit_votes, day, me
      WHERE user_id = me.id AND created_at >= day.since),
    -- Publications des autres seulement.
    (SELECT count(*)::integer FROM myvault.post_likes l
      JOIN myvault.posts p ON p.id = l.post_id, day, me
      WHERE l.user_id = me.id AND p.author_id <> me.id AND l.created_at >= day.since),
    (SELECT count(*)::integer FROM myvault.messages, day, me
      WHERE sender_id = me.id AND created_at >= day.since),
    -- Proposition publique (Fil → Échanges) ou directe à un joueur.
    (SELECT count(*)::integer FROM myvault.trade_offers, day, me
      WHERE author_id = me.id AND created_at >= day.since)
    + (SELECT count(*)::integer FROM myvault.trades, day, me
      WHERE proposer_id = me.id AND created_at >= day.since),
    (SELECT count(*)::integer FROM myvault.listings, day, me
      WHERE seller_id = me.id AND created_at >= day.since)
  FROM me
  WHERE me.id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION myvault.level_commu_today() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.level_commu_today() TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (46);
COMMIT;
