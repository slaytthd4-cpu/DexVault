-- À appliquer avec le propriétaire de la base.
-- Notifications du téléphone : le joueur choisit lesquelles il reçoit
-- (Paramètres → Notifications, demande d'Evan du 22 décembre 2026).
-- - profiles.push_off : les types coupés ; vide = tout arrive, comme avant.
-- - push_wanted(appareils, type) : parmi des appareils déjà choisis par
--   push_targets, message_push_targets ou event_push_targets, ceux dont le
--   joueur n'a pas coupé ce type.
-- La cloche n'est pas concernée. Aucune donnée existante n'est modifiée.
BEGIN;

ALTER TABLE myvault.profiles
  ADD COLUMN push_off text[] NOT NULL DEFAULT '{}'
    CHECK (push_off <@ ARRAY['messages', 'echanges', 'abonnes', 'publications', 'authentification']::text[]
      AND cardinality(push_off) <= 5);

CREATE FUNCTION myvault.push_wanted(devices text[], category text)
RETURNS TABLE (endpoint text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT s.endpoint FROM myvault.push_subscriptions s
  LEFT JOIN myvault.profiles p ON p.user_id = s.user_id
  WHERE s.endpoint = ANY(devices)
    AND myvault.current_user_id() IS NOT NULL
    AND NOT coalesce(category = ANY(p.push_off), false)
$$;
REVOKE ALL ON FUNCTION myvault.push_wanted(text[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.push_wanted(text[], text) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (49);
COMMIT;
