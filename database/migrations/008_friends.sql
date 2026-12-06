-- À appliquer avec le propriétaire de myvault_v2.
-- Amis : demandes d'amis (en attente ou acceptées) et blocages.
--
-- - Une demande lie deux comptes, une seule fois quel que soit le sens.
-- - Chaque compte ne voit que les demandes qui le concernent, et seul le
--   destinataire peut accepter une demande.
-- - Chaque compte ne voit que les blocages qu'il a faits lui-même.
-- - Les profils (pseudo, avatar) deviennent visibles entre deux comptes liés
--   par une demande ou une amitié, et des comptes qu'on a bloqués. Les
--   réglages de confidentialité restent privés (le site ne les renvoie pas).
-- - Recherche d'un joueur : uniquement par pseudo exact, jamais de liste.
-- - Tout est supprimé avec le compte. Le propriétaire peut tout lire pour la
--   sauvegarde.
BEGIN;
CREATE TABLE myvault.friendships (
  requester_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
CREATE UNIQUE INDEX friendships_pair_idx ON myvault.friendships
  (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX friendships_addressee_idx ON myvault.friendships(addressee_id);

CREATE TABLE myvault.blocks (
  blocker_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX blocks_blocked_idx ON myvault.blocks(blocked_id);

ALTER TABLE myvault.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.friendships FORCE ROW LEVEL SECURITY;
CREATE POLICY friendship_read ON myvault.friendships FOR SELECT
  USING (myvault.current_user_id() IN (requester_id, addressee_id));
CREATE POLICY friendship_request ON myvault.friendships FOR INSERT
  WITH CHECK (requester_id = myvault.current_user_id() AND status = 'pending');
CREATE POLICY friendship_accept ON myvault.friendships FOR UPDATE
  USING (addressee_id = myvault.current_user_id())
  WITH CHECK (addressee_id = myvault.current_user_id());
CREATE POLICY friendship_remove ON myvault.friendships FOR DELETE
  USING (myvault.current_user_id() IN (requester_id, addressee_id));

ALTER TABLE myvault.blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.blocks FORCE ROW LEVEL SECURITY;
CREATE POLICY own_blocks ON myvault.blocks
  USING (blocker_id = myvault.current_user_id())
  WITH CHECK (blocker_id = myvault.current_user_id());

-- Profils visibles : le sien, ceux des comptes liés par une demande ou une
-- amitié, et ceux qu'on a bloqués (pour pouvoir les débloquer).
CREATE POLICY linked_profiles ON myvault.profiles FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM myvault.friendships f
      WHERE (f.requester_id = myvault.current_user_id() AND f.addressee_id = user_id)
         OR (f.addressee_id = myvault.current_user_id() AND f.requester_id = user_id))
    OR EXISTS (SELECT 1 FROM myvault.blocks b
      WHERE b.blocker_id = myvault.current_user_id() AND b.blocked_id = user_id)
  );

-- Recherche par pseudo exact : rend le compte seulement s'il existe, n'est
-- pas le sien et qu'aucun des deux n'a bloqué l'autre. Exécutée avec les
-- droits du propriétaire (lecture seule), qui voit tous les profils.
CREATE FUNCTION myvault.find_player(wanted text)
RETURNS TABLE (user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT p.user_id FROM myvault.profiles p
  WHERE p.handle = lower(btrim(wanted))
    AND myvault.current_user_id() IS NOT NULL
    AND p.user_id <> myvault.current_user_id()
    AND NOT EXISTS (SELECT 1 FROM myvault.blocks b
      WHERE (b.blocker_id = p.user_id AND b.blocked_id = myvault.current_user_id())
         OR (b.blocker_id = myvault.current_user_id() AND b.blocked_id = p.user_id))
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['friendships', 'blocks'] LOOP
    EXECUTE format('CREATE POLICY backup_read ON myvault.%I FOR SELECT TO %I USING (true)', t, current_user);
  END LOOP;
END;
$$;
REVOKE ALL ON myvault.friendships, myvault.blocks FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.find_player(text) FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.friendships, myvault.blocks TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.find_player(text) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (8);
COMMIT;
