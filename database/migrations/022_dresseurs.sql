-- À appliquer avec le propriétaire de la base.
-- Premier lancement, étape « Des dresseurs à suivre ». Un compte tout neuf n'a
-- pas encore de goûts : les suggestions d'Explorer (même Pokémon préféré, même
-- Graal, mêmes cartes en vitrine) sont donc vides. On lui propose plutôt les
-- profils visibles les plus suivis, sans lui-même ni ceux qu'il suit déjà.
BEGIN;

CREATE FUNCTION myvault.explore_trainers(allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH trainers AS (
    SELECT p AS profile, p.handle, u.display_name,
      (SELECT count(*) FROM myvault.follows f WHERE f.followed_id = p.user_id) AS followers
    FROM myvault.profiles p
    JOIN myvault.users u ON u.id = p.user_id
    WHERE myvault.explore_reader_allowed(allowed_handles)
      AND p.handle IS NOT NULL
      AND p.user_id <> myvault.current_user_id()
      AND myvault.post_author_visible(p.user_id, allowed_handles)
      AND NOT EXISTS (SELECT 1 FROM myvault.follows f
        WHERE f.follower_id = myvault.current_user_id() AND f.followed_id = p.user_id)
    ORDER BY followers DESC, p.handle LIMIT 8
  )
  SELECT jsonb_build_object('collectors', coalesce((
    SELECT jsonb_agg(myvault.explore_collector_json(t.profile, t.display_name)
      ORDER BY t.followers DESC, t.handle) FROM trainers t
  ), '[]'::jsonb))
$$;

REVOKE ALL ON FUNCTION myvault.explore_trainers(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.explore_trainers(text[]) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (22);
COMMIT;
