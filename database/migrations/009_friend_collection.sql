-- À appliquer avec le propriétaire de myvault_v2.
-- Collection d'un ami, en lecture seule.
--
-- La collection d'un compte reste protégée par la sécurité par ligne : le site
-- ne peut lire que celle du compte connecté. Cette fonction est la seule
-- exception : elle rend la collection d'un autre compte uniquement si
--   - les deux comptes sont amis (demande acceptée),
--   - et ce compte a choisi « Mes amis » ou « Mes amis et mon lien ».
-- Elle s'exécute avec les droits de lecture du propriétaire (aucune écriture)
-- et le serveur retire ensuite les détails privés (prix d'achat, notes,
-- provenance, dates) avant de répondre.
BEGIN;
CREATE FUNCTION myvault.friend_collection(friend uuid)
RETURNS TABLE (content jsonb, show_value boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT coalesce(s.content, '{}'::jsonb), p.show_value
  FROM myvault.profiles p
  LEFT JOIN myvault.collection_snapshots s ON s.owner_id = p.user_id
  WHERE p.user_id = friend
    AND myvault.current_user_id() IS NOT NULL
    AND p.collection_visibility IN ('friends', 'link')
    AND EXISTS (SELECT 1 FROM myvault.friendships f
      WHERE f.status = 'accepted'
        AND ((f.requester_id = myvault.current_user_id() AND f.addressee_id = friend)
          OR (f.addressee_id = myvault.current_user_id() AND f.requester_id = friend)))
$$;
REVOKE ALL ON FUNCTION myvault.friend_collection(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.friend_collection(uuid) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (9);
COMMIT;
