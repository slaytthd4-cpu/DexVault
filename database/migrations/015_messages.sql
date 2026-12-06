-- À appliquer avec le propriétaire de myvault_v2.
-- Messagerie (docs/COMMUNAUTE.md, « Brique Messagerie ») : conversations
-- privées entre deux joueurs, texte et cartes du catalogue, demandes de
-- message pour les inconnus, signalements.
--
-- - profiles.messages_from : « Qui peut m'écrire ? » (tout le monde, mes amis
--   seulement, personne). Par défaut : tout le monde, le premier message d'un
--   inconnu étant une demande.
-- - conversations : deux joueurs (user_a < user_b), qui l'a commencée. Jamais
--   modifiée ; visible seulement des deux joueurs.
-- - conversation_members : ce qui ne regarde qu'un joueur (demande acceptée,
--   dernier message lu, historique effacé jusqu'à). Chacun sa ligne.
-- - messages : lisibles seulement des deux joueurs. L'envoi est vérifié par
--   myvault.can_send() : pas de blocage, réglage du destinataire respecté,
--   un seul message tant qu'une demande n'est pas acceptée.
-- - message_reports : signalement d'un message reçu, avec une copie du texte.
--   Chaque joueur ne voit que les siens.
-- - Les fonctions de lecture rendent le nom, le pseudo et l'avatar de l'autre
--   joueur d'une conversation (jamais ses réglages ni son e-mail). Exécutées
--   avec les droits de lecture du propriétaire (aucune écriture).
-- - Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte.
--   Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;
ALTER TABLE myvault.profiles ADD COLUMN messages_from text NOT NULL DEFAULT 'everyone'
  CHECK (messages_from IN ('everyone', 'friends', 'nobody'));

CREATE TABLE myvault.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  user_b uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  started_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_a < user_b),
  CHECK (started_by IN (user_a, user_b)),
  UNIQUE (user_a, user_b)
);
CREATE INDEX conversations_b_idx ON myvault.conversations(user_b);

CREATE TABLE myvault.conversation_members (
  conversation_id uuid NOT NULL REFERENCES myvault.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  accepted boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  cleared_at timestamptz,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conversation_members_user_idx ON myvault.conversation_members(user_id);

CREATE TABLE myvault.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES myvault.conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 1000),
  card_id text CHECK (
    card_id IS NULL OR (length(card_id) <= 120
      AND card_id ~ '^[A-Za-z0-9]([A-Za-z0-9._!-]|%3F)*$'
      AND position('..' IN card_id) = 0)
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (btrim(body) <> '' OR card_id IS NOT NULL)
);
CREATE INDEX messages_conversation_idx ON myvault.messages(conversation_id, created_at DESC);
CREATE INDEX messages_sender_idx ON myvault.messages(sender_id, created_at DESC);

CREATE TABLE myvault.message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  reported_id uuid REFERENCES myvault.users(id) ON DELETE SET NULL,
  message_id uuid REFERENCES myvault.messages(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (reason IN ('harcelement', 'arnaque', 'choquant', 'spam', 'autre')),
  excerpt text NOT NULL CHECK (length(excerpt) <= 1200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, message_id)
);
CREATE INDEX message_reports_recent_idx ON myvault.message_reports(created_at DESC);

-- Un blocage entre le compte connecté et un autre joueur, dans un sens ou
-- dans l'autre ? (Seulement pour un couple qui inclut le compte connecté.)
CREATE FUNCTION myvault.blocked_with(other uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM myvault.blocks b
    WHERE (b.blocker_id = myvault.current_user_id() AND b.blocked_id = other)
       OR (b.blocker_id = other AND b.blocked_id = myvault.current_user_id()))
$$;

-- Le compte connecté peut-il commencer une conversation avec ce joueur ?
-- 'open' (amis), 'request' (inconnu qui accepte les demandes) ou NULL (refusé :
-- pas de pseudo, blocage, « Mes amis seulement » ou « Personne »).
CREATE FUNCTION myvault.message_access(target uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT CASE
    WHEN myvault.current_user_id() IS NULL OR target = myvault.current_user_id() THEN NULL
    WHEN NOT EXISTS (SELECT 1 FROM myvault.profiles
      WHERE user_id = myvault.current_user_id() AND handle IS NOT NULL) THEN NULL
    WHEN p.handle IS NULL OR p.messages_from = 'nobody' THEN NULL
    WHEN myvault.blocked_with(target) THEN NULL
    WHEN myvault.are_friends(target, myvault.current_user_id()) THEN 'open'
    WHEN p.messages_from = 'friends' THEN NULL
    ELSE 'request'
  END
  FROM (SELECT target AS user_id) t
  LEFT JOIN myvault.profiles p ON p.user_id = t.user_id
$$;

-- Le compte connecté peut-il envoyer un message dans cette conversation ?
-- Il en fait partie, aucun blocage, l'autre n'a pas choisi « Personne », et :
-- ils sont amis, ou l'autre a accepté (ou commencé) la conversation, ou bien
-- c'est le tout premier message d'une demande vers un joueur qui accepte les
-- demandes des inconnus.
CREATE FUNCTION myvault.can_send(conversation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT coalesce((
    SELECT NOT myvault.blocked_with(o.other)
      AND p.handle IS NOT NULL
      AND p.messages_from <> 'nobody'
      AND (myvault.are_friends(o.other, myvault.current_user_id())
        OR EXISTS (SELECT 1 FROM myvault.conversation_members m
          WHERE m.conversation_id = c.id AND m.user_id = o.other AND m.accepted)
        OR (p.messages_from = 'everyone'
          AND NOT EXISTS (SELECT 1 FROM myvault.messages s
            WHERE s.conversation_id = c.id AND s.sender_id = myvault.current_user_id())))
    FROM myvault.conversations c
    CROSS JOIN LATERAL (SELECT CASE WHEN c.user_a = myvault.current_user_id()
      THEN c.user_b ELSE c.user_a END AS other) o
    LEFT JOIN myvault.profiles p ON p.user_id = o.other
    WHERE c.id = conversation
      AND myvault.current_user_id() IN (c.user_a, c.user_b)
  ), false)
$$;

ALTER TABLE myvault.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.conversations FORCE ROW LEVEL SECURITY;
CREATE POLICY conversation_read ON myvault.conversations FOR SELECT
  USING (myvault.current_user_id() IN (user_a, user_b));
CREATE POLICY conversation_start ON myvault.conversations FOR INSERT
  WITH CHECK (started_by = myvault.current_user_id()
    AND myvault.current_user_id() IN (user_a, user_b)
    AND myvault.message_access(CASE WHEN user_a = myvault.current_user_id()
      THEN user_b ELSE user_a END) IS NOT NULL);

ALTER TABLE myvault.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.conversation_members FORCE ROW LEVEL SECURITY;
CREATE POLICY own_membership ON myvault.conversation_members
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id()
    AND EXISTS (SELECT 1 FROM myvault.conversations c
      WHERE c.id = conversation_id AND myvault.current_user_id() IN (c.user_a, c.user_b)));

ALTER TABLE myvault.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.messages FORCE ROW LEVEL SECURITY;
CREATE POLICY message_read ON myvault.messages FOR SELECT
  USING (EXISTS (SELECT 1 FROM myvault.conversations c
    WHERE c.id = conversation_id AND myvault.current_user_id() IN (c.user_a, c.user_b)));
CREATE POLICY message_send ON myvault.messages FOR INSERT
  WITH CHECK (sender_id = myvault.current_user_id()
    AND myvault.can_send(conversation_id));

ALTER TABLE myvault.message_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.message_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY report_read ON myvault.message_reports FOR SELECT
  USING (reporter_id = myvault.current_user_id());
CREATE POLICY report_send ON myvault.message_reports FOR INSERT
  WITH CHECK (reporter_id = myvault.current_user_id()
    AND EXISTS (SELECT 1 FROM myvault.messages m
      WHERE m.id = message_id AND m.sender_id = reported_id
        AND m.sender_id <> myvault.current_user_id()));

-- L'autre joueur d'une future conversation (bouton « Écrire », pseudo
-- exact) : nom, pseudo, avatar, accès et conversation existante. Rien si un
-- blocage existe ou s'il n'a pas de pseudo.
CREATE FUNCTION myvault.message_target(target uuid)
RETURNS TABLE (user_id uuid, display_name text, handle text, avatar_card_id text,
  access text, conversation_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT u.id, u.display_name, p.handle, p.avatar_card_id,
    myvault.message_access(u.id),
    (SELECT c.id FROM myvault.conversations c
      WHERE c.user_a = LEAST(u.id, myvault.current_user_id())
        AND c.user_b = GREATEST(u.id, myvault.current_user_id()))
  FROM myvault.users u
  JOIN myvault.profiles p ON p.user_id = u.id
  WHERE u.id = target
    AND myvault.current_user_id() IS NOT NULL
    AND target <> myvault.current_user_id()
    AND p.handle IS NOT NULL
    AND NOT myvault.blocked_with(target)
$$;

-- Conversations du compte connecté (une seule si « wanted » est donné) :
-- l'autre joueur, l'état de la demande, le dernier message visible, le nombre
-- de messages non lus et s'il peut encore écrire. Sans les conversations
-- avec un joueur qu'il a bloqué, ni celles dont il a effacé tout l'historique.
CREATE FUNCTION myvault.my_conversations(wanted uuid)
RETURNS TABLE (id uuid, other_id uuid, display_name text, handle text, avatar_card_id text,
  started_by uuid, friends boolean, mine_accepted boolean, other_accepted boolean,
  read_at timestamptz, cleared_at timestamptz,
  last_body text, last_card_id text, last_sender uuid, last_at timestamptz,
  unread integer, can_send boolean)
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
        AND n.created_at > coalesce(greatest(me.read_at, me.cleared_at), '-infinity')),
    myvault.can_send(c.id)
  FROM myvault.conversations c
  CROSS JOIN LATERAL (SELECT CASE WHEN c.user_a = myvault.current_user_id()
    THEN c.user_b ELSE c.user_a END AS other) o
  JOIN myvault.users u ON u.id = o.other
  LEFT JOIN myvault.profiles p ON p.user_id = o.other
  LEFT JOIN myvault.conversation_members me
    ON me.conversation_id = c.id AND me.user_id = myvault.current_user_id()
  LEFT JOIN myvault.conversation_members them
    ON them.conversation_id = c.id AND them.user_id = o.other
  CROSS JOIN LATERAL (SELECT m.body, m.card_id, m.sender_id, m.created_at
    FROM myvault.messages m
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

-- Appareils de l'autre joueur d'une conversation, pour le prévenir d'un
-- nouveau message (aucun en cas de blocage ou s'il a choisi « Personne »).
CREATE FUNCTION myvault.message_push_targets(conversation uuid)
RETURNS TABLE (endpoint text, p256dh text, auth text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT s.endpoint, s.p256dh, s.auth
  FROM myvault.conversations c
  CROSS JOIN LATERAL (SELECT CASE WHEN c.user_a = myvault.current_user_id()
    THEN c.user_b ELSE c.user_a END AS other) o
  JOIN myvault.push_subscriptions s ON s.user_id = o.other
  JOIN myvault.profiles p ON p.user_id = o.other
  WHERE c.id = conversation
    AND myvault.current_user_id() IN (c.user_a, c.user_b)
    AND p.messages_from <> 'nobody'
    AND NOT myvault.blocked_with(o.other)
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['conversations', 'conversation_members', 'messages', 'message_reports'] LOOP
    EXECUTE format('CREATE POLICY backup_read ON myvault.%I FOR SELECT TO %I USING (true)', t, current_user);
  END LOOP;
END;
$$;
REVOKE ALL ON myvault.conversations, myvault.conversation_members, myvault.messages,
  myvault.message_reports FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.blocked_with(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.message_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.can_send(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.message_target(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.my_conversations(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.message_push_targets(uuid) FROM PUBLIC;
GRANT SELECT, INSERT ON myvault.conversations TO myvault_authapp;
GRANT SELECT, INSERT, UPDATE ON myvault.conversation_members TO myvault_authapp;
GRANT SELECT, INSERT ON myvault.messages, myvault.message_reports TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.blocked_with(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.message_access(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.can_send(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.message_target(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.my_conversations(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.message_push_targets(uuid) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (15);
COMMIT;
