-- À appliquer avec le propriétaire de la base, après la 038.
-- Espace Commu fermé selon l'âge (audit du 9 décembre 2026) : un compte dont
-- la date de naissance est inconnue, qui a moins de 13 ans, ou moins de 15 ans
-- sans l'accord d'un parent n'entre pas dans l'Espace Commu (server/app.cjs).
-- Ici, son profil et ses publications n'y sont plus visibles pour les autres
-- non plus, et on ne peut pas s'y abonner :
-- - myvault.commu_closed(compte) ;
-- - profile_visible, public_profile, post_actor_visible et can_follow (copies
--   de 018 et 024) le vérifient en plus.
-- Aucune donnée n'est modifiée : le profil réapparaît dès que l'âge est donné
-- (et l'accord du parent reçu).
BEGIN;

CREATE FUNCTION myvault.commu_closed(target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM myvault.users u WHERE u.id = target
    AND (u.birth_date IS NULL
      OR u.birth_date > current_date - interval '13 years'
      OR (u.birth_date > current_date - interval '15 years'
        AND u.parent_consent_at IS NULL)))
$$;
REVOKE ALL ON FUNCTION myvault.commu_closed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.commu_closed(uuid) TO myvault_authapp;

-- Copies de 017/018/024, avec « NOT myvault.commu_closed(…) » en plus.
CREATE OR REPLACE FUNCTION myvault.profile_visible(target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL AND (
    target = myvault.current_user_id()
    OR EXISTS (SELECT 1 FROM myvault.profiles p
      WHERE p.user_id = target AND p.handle IS NOT NULL
        AND NOT myvault.blocked_with(target)
        AND NOT myvault.is_suspended(target)
        AND NOT myvault.commu_closed(target)
        AND NOT myvault.post_hidden('profile', target)
        AND (p.profile_visibility IN ('players', 'public')
          OR myvault.are_friends(target, myvault.current_user_id()))))
$$;

CREATE OR REPLACE FUNCTION myvault.public_profile(wanted text)
RETURNS SETOF myvault.player_card
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT c.* FROM myvault.profiles p
  CROSS JOIN LATERAL myvault.profile_card(p.user_id) c
  WHERE p.handle = lower(btrim(wanted))
    AND p.profile_visibility = 'public'
    AND NOT myvault.is_suspended(p.user_id)
    AND NOT myvault.commu_closed(p.user_id)
    AND NOT myvault.post_hidden('profile', p.user_id)
    AND (myvault.current_user_id() IS NULL OR NOT myvault.blocked_with(p.user_id))
$$;

CREATE OR REPLACE FUNCTION myvault.post_actor_visible(target uuid, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND NOT myvault.is_suspended(target)
    AND (target = myvault.current_user_id() OR NOT myvault.commu_closed(target))
    AND NOT myvault.blocked_with(target)
    AND NOT myvault.post_hidden('profile', target)
    AND EXISTS (SELECT 1 FROM myvault.profiles p
      WHERE p.user_id = target AND p.handle IS NOT NULL
        AND (allowed_handles IS NULL OR p.handle = ANY(allowed_handles)))
$$;

CREATE OR REPLACE FUNCTION myvault.can_follow(target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND target <> myvault.current_user_id()
    AND EXISTS (SELECT 1 FROM myvault.profiles p
      WHERE p.user_id = target AND p.handle IS NOT NULL)
    AND NOT myvault.blocked_with(target)
    AND NOT myvault.is_suspended(target)
    AND NOT myvault.commu_closed(target)
    AND NOT myvault.post_hidden('profile', target)
$$;

INSERT INTO myvault.schema_migrations(version) VALUES (39);
COMMIT;
