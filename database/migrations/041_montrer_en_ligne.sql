-- À appliquer avec le propriétaire de la base.
-- « Montrer quand je suis en ligne » (Paramètres, audit I4) : un interrupteur,
-- allumé par défaut. Éteint, le joueur n'apparaît plus « En ligne » ni « Vu il
-- y a… », et ne voit plus celui des autres non plus (comme WhatsApp).
-- seen_at() est remplacée à l'identique, avec ces deux conditions en plus ;
-- online_contacts() et my_conversations() passent par elle.
-- Aucune donnée existante n'est modifiée.
BEGIN;

ALTER TABLE myvault.profiles
  ADD COLUMN show_online boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION myvault.seen_at(other uuid)
RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT least(s.seen_at, now()) FROM myvault.presence s
  WHERE s.user_id = other
    AND myvault.current_user_id() IS NOT NULL
    AND other <> myvault.current_user_id()
    AND NOT myvault.blocked_with(other)
    AND NOT myvault.is_suspended(other)
    AND coalesce((SELECT p.show_online FROM myvault.profiles p
      WHERE p.user_id = other), true)
    AND coalesce((SELECT p.show_online FROM myvault.profiles p
      WHERE p.user_id = myvault.current_user_id()), true)
    AND (myvault.are_friends(other, myvault.current_user_id())
      OR EXISTS (SELECT 1 FROM myvault.conversations c
        JOIN myvault.conversation_members a ON a.conversation_id = c.id
          AND a.user_id = myvault.current_user_id() AND a.accepted
        JOIN myvault.conversation_members b ON b.conversation_id = c.id
          AND b.user_id = other AND b.accepted
        WHERE c.user_a = least(other, myvault.current_user_id())
          AND c.user_b = greatest(other, myvault.current_user_id())))
$$;
REVOKE ALL ON FUNCTION myvault.seen_at(uuid) FROM PUBLIC;

INSERT INTO myvault.schema_migrations(version) VALUES (41);
COMMIT;
