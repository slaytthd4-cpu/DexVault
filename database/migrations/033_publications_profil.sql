-- À appliquer avec le propriétaire de la base.
-- Haut du profil (maquette DexVault) : le compteur « Publications » à côté des
-- abonnés et abonnements, dans Mon compte et sur le Profil de l'Espace Commu.
-- myvault.post_count() compte les publications d'un joueur avec les mêmes
-- règles que l'onglet Posts de son profil (myvault.post_feed, portée
-- « author ») : profil visible du joueur qui lit, blocages, suspension,
-- publications retirées par la modération. Aucune donnée n'est modifiée.
BEGIN;

CREATE FUNCTION myvault.post_count(author uuid, allowed_handles text[] DEFAULT NULL)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT count(*)::int FROM myvault.posts p
    WHERE p.author_id = author
      AND myvault.post_author_visible(p.author_id, allowed_handles)
      AND NOT myvault.post_hidden('post', p.id)
$$;

REVOKE ALL ON FUNCTION myvault.post_count(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.post_count(uuid, text[]) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (33);
COMMIT;
