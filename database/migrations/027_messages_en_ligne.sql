-- À appliquer avec le propriétaire de la base.
-- Messages au niveau de la maquette (docs/COMMUNAUTE.md, « Brique
-- Messagerie ») :
-- - « En ligne » : chaque compte note l'heure de sa dernière visite de
--   l'Espace Commu (table presence, au plus une écriture par minute). Elle ne
--   se voit que entre abonnés réciproques ou dans une conversation acceptée
--   des deux côtés, jamais en cas de blocage ni pour un compte suspendu ;
-- - online_contacts() : la rangée « En ligne » de l'onglet Messages ;
-- - my_conversations() : remplacée à l'identique, avec en plus l'heure de la
--   dernière visite de l'autre joueur (si elle peut se voir) et « contient
--   une carte » (pastille Échanges).
-- Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte.
-- Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;

CREATE TABLE myvault.presence (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE myvault.presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.presence FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON myvault.presence
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.presence FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.presence FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON myvault.presence TO myvault_authapp;

-- Dernière visite d'un autre joueur, si le compte connecté peut la voir
-- (jamais dans le futur), sinon NULL.
CREATE FUNCTION myvault.seen_at(other uuid)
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
    AND (myvault.are_friends(other, myvault.current_user_id())
      OR EXISTS (SELECT 1 FROM myvault.conversations c
        JOIN myvault.conversation_members a ON a.conversation_id = c.id
          AND a.user_id = myvault.current_user_id() AND a.accepted
        JOIN myvault.conversation_members b ON b.conversation_id = c.id
          AND b.user_id = other AND b.accepted
        WHERE c.user_a = least(other, myvault.current_user_id())
          AND c.user_b = greatest(other, myvault.current_user_id())))
$$;

-- Rangée « En ligne » : abonnés réciproques et joueurs d'une conversation
-- acceptée, venus il y a moins de 3 minutes.
CREATE FUNCTION myvault.online_contacts()
RETURNS TABLE (id uuid, display_name text, handle text, avatar_card_id text,
  seen_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT u.id, u.display_name, p.handle, p.avatar_card_id, least(s.seen_at, now())
  FROM myvault.presence s
  JOIN myvault.users u ON u.id = s.user_id
  LEFT JOIN myvault.profiles p ON p.user_id = s.user_id
  WHERE s.seen_at > now() - interval '3 minutes'
    AND myvault.seen_at(s.user_id) IS NOT NULL
  ORDER BY s.seen_at DESC, u.id
  LIMIT 20
$$;

DROP FUNCTION myvault.my_conversations(uuid);
CREATE FUNCTION myvault.my_conversations(wanted uuid)
RETURNS TABLE (id uuid, other_id uuid, display_name text, handle text, avatar_card_id text,
  started_by uuid, friends boolean, mine_accepted boolean, other_accepted boolean,
  read_at timestamptz, cleared_at timestamptz,
  last_body text, last_card_id text, last_sender uuid, last_at timestamptz,
  unread integer, can_send boolean, other_seen_at timestamptz, has_card boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT c.id, o.other, u.display_name, p.handle, p.avatar_card_id, c.started_by,
    myvault.are_friends(o.other, myvault.current_user_id()),
    coalesce(me.accepted, false), coalesce(them.accepted, false),
    me.read_at, me.cleared_at,
    l.body, l.card_id, l.sender_id, l.created_at,
    (SELECT count(*)::int FROM myvault.messages n
      WHERE n.conversation_id = c.id AND n.sender_id = o.other
        AND n.created_at > coalesce(greatest(me.read_at, me.cleared_at), '-infinity')
        AND NOT EXISTS (SELECT 1 FROM myvault.hidden_content h
          WHERE h.kind = 'message' AND h.target_id = n.id)),
    myvault.can_send(c.id),
    myvault.seen_at(o.other),
    EXISTS (SELECT 1 FROM myvault.messages k
      WHERE k.conversation_id = c.id AND k.card_id IS NOT NULL
        AND k.created_at > coalesce(me.cleared_at, '-infinity')
        AND NOT EXISTS (SELECT 1 FROM myvault.hidden_content h
          WHERE h.kind = 'message' AND h.target_id = k.id))
  FROM myvault.conversations c
  CROSS JOIN LATERAL (SELECT CASE WHEN c.user_a = myvault.current_user_id()
    THEN c.user_b ELSE c.user_a END AS other) o
  JOIN myvault.users u ON u.id = o.other
  LEFT JOIN myvault.profiles p ON p.user_id = o.other
  LEFT JOIN myvault.conversation_members me
    ON me.conversation_id = c.id AND me.user_id = myvault.current_user_id()
  LEFT JOIN myvault.conversation_members them
    ON them.conversation_id = c.id AND them.user_id = o.other
  CROSS JOIN LATERAL (SELECT
      CASE WHEN x.hidden THEN '🛡️ Message masqué par la modération' ELSE m.body END AS body,
      CASE WHEN x.hidden THEN NULL ELSE m.card_id END AS card_id,
      m.sender_id, m.created_at
    FROM myvault.messages m
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM myvault.hidden_content h
      WHERE h.kind = 'message' AND h.target_id = m.id) AS hidden) x
    WHERE m.conversation_id = c.id
      AND m.created_at > coalesce(me.cleared_at, '-infinity')
    ORDER BY m.created_at DESC, m.id DESC LIMIT 1) l
  WHERE myvault.current_user_id() IN (c.user_a, c.user_b)
    AND (wanted IS NULL OR c.id = wanted)
    AND NOT EXISTS (SELECT 1 FROM myvault.blocks b
      WHERE b.blocker_id = myvault.current_user_id() AND b.blocked_id = o.other)
  ORDER BY l.created_at DESC, c.id
  LIMIT 200
$$;

REVOKE ALL ON FUNCTION
  myvault.seen_at(uuid),
  myvault.online_contacts(),
  myvault.my_conversations(uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  myvault.online_contacts(),
  myvault.my_conversations(uuid)
TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (27);
COMMIT;
