-- À appliquer avec le propriétaire de la base, après la 046 (objectifs variés).
-- Récompenses à gagner et Dressing (demande d'Evan, 16 décembre 2026) :
-- - titres de collectionneur (badges de collection au niveau Or, badges
--   secrets, séries de 14 et 30 jours) ;
-- - cadres holographiques autour de la photo (meilleure série de jours) ;
-- - décors de profil légendaires (niveaux 20, 40, 60, 80, 100) ;
-- - couvertures de classeurs exclusives (extensions complétées).
-- Les conditions sont dans server/rewards.cjs. Une récompense gagnée reste
-- gagnée. Le titre et le cadre portés se voient sur le profil, pour ceux qui
-- peuvent voir ce profil (myvault.player_look_of). Le décor porté reste
-- dans myvault.profiles.banner. Aucune donnée existante n'est modifiée.
BEGIN;

-- Récompenses gagnées (« title:globe-trotteur », « frame:holo-bleu »,
-- « decor:legende-cosmos », « cover:reverse »).
-- seen : déjà annoncée au joueur (petite fenêtre ou fête).
CREATE TABLE myvault.rewards (
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  reward text NOT NULL
    CHECK (reward ~ '^(title|frame|decor|cover):[a-z0-9-]{1,40}$'),
  seen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, reward)
);

-- Badges de collection déjà vus par le serveur pour les récompenses (titres
-- et nombre d'extensions complétées), envoyés par l'appli. Mêmes clés que
-- myvault.level_badges (« f:collector:2 », « x:twins », « s:sv1 »).
CREATE TABLE myvault.reward_badges (
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (length(key) BETWEEN 3 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rewards', 'reward_badges'] LOOP
    EXECUTE format('ALTER TABLE myvault.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE myvault.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY account_isolation ON myvault.%I USING (user_id = myvault.current_user_id()) WITH CHECK (user_id = myvault.current_user_id())', t);
    EXECUTE format('CREATE POLICY backup_read ON myvault.%I FOR SELECT TO %I USING (true)', t, current_user);
    EXECUTE format('REVOKE ALL ON myvault.%I FROM PUBLIC', t);
  END LOOP;
END;
$$;
-- Écrit en toutes lettres : la remise des droits de la beta le rejoue.
GRANT SELECT, INSERT, UPDATE ON myvault.rewards TO myvault_authapp;
GRANT SELECT, INSERT ON myvault.reward_badges TO myvault_authapp;

-- Titre et cadre portés (vides : rien d'affiché).
ALTER TABLE myvault.player_xp
  ADD COLUMN title text CHECK (title ~ '^[a-z0-9-]{1,40}$'),
  ADD COLUMN frame text CHECK (frame ~ '^[a-z0-9-]{1,40}$');

-- Titre et cadre portés par un joueur, si son profil est visible.
CREATE FUNCTION myvault.player_look_of(target uuid)
RETURNS TABLE (title text, frame text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT x.title, x.frame FROM myvault.player_xp x
  WHERE x.user_id = target AND myvault.profile_visible(target)
$$;
REVOKE ALL ON FUNCTION myvault.player_look_of(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.player_look_of(uuid) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (47);
COMMIT;
