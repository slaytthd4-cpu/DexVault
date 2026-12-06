-- À appliquer avec le propriétaire de myvault_v2.
-- Modération (docs/COMMUNAUTE.md, « Brique Modération ») : signalements des
-- nouveautés du fil, suite donnée aux signalements, contenus masqués et
-- comptes suspendus, réservés aux modérateurs.
--
-- - moderators : les comptes modérateurs. La migration y met le compte au
--   pseudo « slaytthd » (le propriétaire du site), s'il existe.
-- - content_reports : signalement d'une nouveauté du fil (plus tard : posts,
--   profils, annonces), avec une copie du contenu. Le joueur ne voit que les
--   siens ; les modérateurs les voient tous et y donnent une suite.
-- - message_reports : trois colonnes en plus pour la suite donnée. Les
--   signalements déjà reçus restent « à traiter » (status = 'open').
-- - hidden_content : contenus masqués par un modérateur (message ou
--   nouveauté). Rien n'est supprimé : le propriétaire garde tout pour la
--   sauvegarde.
-- - suspensions : comptes suspendus. Un compte suspendu peut se connecter et
--   voir sa collection, mais la base refuse qu'il écrive un message, commence
--   une conversation, partage une nouveauté, réagisse, fasse coucou ou
--   demande quelqu'un en ami (politiques restrictives « account_active »).
-- - community_feed(), activity_visible() et my_conversations() sont
--   remplacées à l'identique, sans les contenus masqués ni les nouveautés
--   d'un compte suspendu.
-- - moderation_queue() et moderation_suspended() : lectures réservées aux
--   modérateurs (nom et pseudo des joueurs, jamais leur e-mail).
-- - Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte.
--   Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;
CREATE TABLE myvault.moderators (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE myvault.suspensions (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (btrim(reason) <> '' AND length(reason) <= 300),
  created_by uuid REFERENCES myvault.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE myvault.hidden_content (
  kind text NOT NULL CHECK (kind IN ('message', 'activity')),
  target_id uuid NOT NULL,
  created_by uuid REFERENCES myvault.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, target_id)
);

CREATE TABLE myvault.content_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  reported_id uuid REFERENCES myvault.users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('activity')),
  target_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('harcelement', 'arnaque', 'choquant', 'spam', 'autre')),
  excerpt text NOT NULL CHECK (length(excerpt) <= 1200),
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'hidden', 'suspended', 'dismissed')),
  handled_by uuid REFERENCES myvault.users(id) ON DELETE SET NULL,
  handled_at timestamptz,
  UNIQUE (reporter_id, kind, target_id)
);
CREATE INDEX content_reports_open_idx ON myvault.content_reports(created_at DESC) WHERE status = 'open';
CREATE INDEX content_reports_reported_idx ON myvault.content_reports(reported_id);

ALTER TABLE myvault.message_reports
  ADD COLUMN status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'hidden', 'suspended', 'dismissed')),
  ADD COLUMN handled_by uuid REFERENCES myvault.users(id) ON DELETE SET NULL,
  ADD COLUMN handled_at timestamptz;
CREATE INDEX message_reports_reported_idx ON myvault.message_reports(reported_id);

-- Le compte connecté est-il modérateur ?
CREATE FUNCTION myvault.is_moderator()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL AND EXISTS (SELECT 1 FROM myvault.moderators m
    WHERE m.user_id = myvault.current_user_id())
$$;

-- Ce compte est-il suspendu ?
CREATE FUNCTION myvault.is_suspended(target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM myvault.suspensions s WHERE s.user_id = target)
$$;

-- Le compte connecté peut-il voir cette nouveauté ? La sienne, ou celle d'un
-- ami accepté dont la collection est ouverte ; jamais une nouveauté masquée
-- ni celle d'un compte suspendu (sauf la sienne).
CREATE OR REPLACE FUNCTION myvault.activity_visible(activity uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM myvault.activities a
    JOIN myvault.profiles p ON p.user_id = a.user_id
    WHERE a.id = activity
      AND myvault.current_user_id() IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM myvault.hidden_content h
        WHERE h.kind = 'activity' AND h.target_id = a.id)
      AND (a.user_id = myvault.current_user_id()
        OR (p.collection_visibility IN ('friends', 'link')
          AND myvault.are_friends(a.user_id, myvault.current_user_id())
          AND NOT myvault.is_suspended(a.user_id))))
$$;

-- De quoi signaler une nouveauté visible d'un autre joueur : son auteur et
-- son contenu. Rien si elle n'est pas visible ou si c'est la sienne.
CREATE FUNCTION myvault.activity_for_report(activity uuid)
RETURNS TABLE (user_id uuid, kind text, key text, data jsonb, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT a.user_id, a.kind, a.key, a.data, a.updated_at
  FROM myvault.activities a
  WHERE a.id = activity
    AND a.user_id <> myvault.current_user_id()
    AND myvault.activity_visible(a.id)
$$;

-- Fil du compte connecté (migration 014), sans les nouveautés masquées ni
-- celles d'un compte suspendu (sauf les siennes).
CREATE OR REPLACE FUNCTION myvault.community_feed(before timestamptz, max_rows integer)
RETURNS TABLE (
  id uuid, user_id uuid, kind text, key text, data jsonb, at timestamptz,
  display_name text, handle text, avatar_card_id text, show_value boolean,
  reactions jsonb, mine text, reactors jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT a.id, a.user_id, a.kind, a.key, a.data, a.updated_at,
    u.display_name, p.handle, p.avatar_card_id, coalesce(p.show_value, false),
    coalesce((SELECT jsonb_object_agg(r.reaction, r.n) FROM (
      SELECT reaction, count(*)::int AS n FROM myvault.activity_reactions
      WHERE activity_id = a.id GROUP BY reaction) r), '{}'::jsonb),
    (SELECT reaction FROM myvault.activity_reactions
      WHERE activity_id = a.id AND activity_reactions.user_id = myvault.current_user_id()),
    CASE WHEN a.user_id = myvault.current_user_id() THEN
      coalesce((SELECT jsonb_agg(jsonb_build_object('name', ru.display_name, 'reaction', r.reaction)
          ORDER BY r.created_at DESC)
        FROM myvault.activity_reactions r JOIN myvault.users ru ON ru.id = r.user_id
        WHERE r.activity_id = a.id), '[]'::jsonb)
    END
  FROM myvault.activities a
  JOIN myvault.users u ON u.id = a.user_id
  LEFT JOIN myvault.profiles p ON p.user_id = a.user_id
  WHERE myvault.current_user_id() IS NOT NULL
    AND a.updated_at < before
    AND a.updated_at > now() - interval '90 days'
    AND NOT EXISTS (SELECT 1 FROM myvault.hidden_content h
      WHERE h.kind = 'activity' AND h.target_id = a.id)
    AND (a.user_id = myvault.current_user_id()
      OR (p.collection_visibility IN ('friends', 'link')
        AND myvault.are_friends(a.user_id, myvault.current_user_id())
        AND NOT myvault.is_suspended(a.user_id)))
  ORDER BY a.updated_at DESC, a.id
  LIMIT LEAST(GREATEST(max_rows, 1), 50)
$$;

-- Conversations du compte connecté (migration 015) : un message masqué
-- n'apparaît plus en aperçu (« Message masqué par la modération ») ni dans
-- les non-lus. La conversation reste là.
CREATE OR REPLACE FUNCTION myvault.my_conversations(wanted uuid)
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
        AND n.created_at > coalesce(greatest(me.read_at, me.cleared_at), '-infinity')
        AND NOT EXISTS (SELECT 1 FROM myvault.hidden_content h
          WHERE h.kind = 'message' AND h.target_id = n.id)),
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

-- Signalements à traiter (messages et nouveautés), du plus récent au plus
-- ancien, pour un modérateur seulement. Pour chacun : qui a signalé, l'auteur,
-- s'il est déjà suspendu, si le contenu est déjà masqué et combien de
-- signalements le visent en tout.
CREATE FUNCTION myvault.moderation_queue(max_rows integer)
RETURNS TABLE (kind text, id uuid, target_id uuid, reason text, excerpt text,
  created_at timestamptz, reporter_id uuid, reporter_name text, reporter_handle text,
  reported_id uuid, reported_name text, reported_handle text,
  reported_suspended boolean, hidden boolean, reports_against integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT q.kind, q.id, q.target_id, q.reason, q.excerpt, q.created_at,
    q.reporter_id, ru.display_name, rp.handle,
    q.reported_id, tu.display_name, tp.handle,
    q.reported_id IS NOT NULL AND myvault.is_suspended(q.reported_id),
    EXISTS (SELECT 1 FROM myvault.hidden_content h
      WHERE h.kind = q.kind AND h.target_id = q.target_id),
    (SELECT count(*)::int FROM myvault.message_reports x WHERE x.reported_id = q.reported_id)
      + (SELECT count(*)::int FROM myvault.content_reports y WHERE y.reported_id = q.reported_id)
  FROM (
    SELECT 'message'::text AS kind, r.id, r.message_id AS target_id, r.reason, r.excerpt,
      r.created_at, r.reporter_id, r.reported_id
    FROM myvault.message_reports r WHERE r.status = 'open'
    UNION ALL
    SELECT r.kind, r.id, r.target_id, r.reason, r.excerpt, r.created_at,
      r.reporter_id, r.reported_id
    FROM myvault.content_reports r WHERE r.status = 'open'
  ) q
  JOIN myvault.users ru ON ru.id = q.reporter_id
  LEFT JOIN myvault.profiles rp ON rp.user_id = q.reporter_id
  LEFT JOIN myvault.users tu ON tu.id = q.reported_id
  LEFT JOIN myvault.profiles tp ON tp.user_id = q.reported_id
  WHERE myvault.is_moderator()
  ORDER BY q.created_at DESC, q.id
  LIMIT LEAST(GREATEST(max_rows, 1), 200)
$$;

-- Comptes suspendus, pour un modérateur seulement.
CREATE FUNCTION myvault.moderation_suspended()
RETURNS TABLE (user_id uuid, display_name text, handle text, reason text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT s.user_id, u.display_name, p.handle, s.reason, s.created_at
  FROM myvault.suspensions s
  JOIN myvault.users u ON u.id = s.user_id
  LEFT JOIN myvault.profiles p ON p.user_id = s.user_id
  WHERE myvault.is_moderator()
  ORDER BY s.created_at DESC
  LIMIT 500
$$;

ALTER TABLE myvault.moderators ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.moderators FORCE ROW LEVEL SECURITY;

ALTER TABLE myvault.suspensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.suspensions FORCE ROW LEVEL SECURITY;
CREATE POLICY suspension_read ON myvault.suspensions FOR SELECT
  USING (user_id = myvault.current_user_id() OR myvault.is_moderator());
CREATE POLICY suspension_add ON myvault.suspensions FOR INSERT
  WITH CHECK (myvault.is_moderator() AND created_by = myvault.current_user_id()
    AND user_id <> myvault.current_user_id());
CREATE POLICY suspension_lift ON myvault.suspensions FOR DELETE
  USING (myvault.is_moderator());

ALTER TABLE myvault.hidden_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.hidden_content FORCE ROW LEVEL SECURITY;
CREATE POLICY hidden_read ON myvault.hidden_content FOR SELECT
  USING (myvault.current_user_id() IS NOT NULL);
CREATE POLICY hidden_add ON myvault.hidden_content FOR INSERT
  WITH CHECK (myvault.is_moderator() AND created_by = myvault.current_user_id());
CREATE POLICY hidden_remove ON myvault.hidden_content FOR DELETE
  USING (myvault.is_moderator());

ALTER TABLE myvault.content_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.content_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY content_report_read ON myvault.content_reports FOR SELECT
  USING (reporter_id = myvault.current_user_id() OR myvault.is_moderator());
CREATE POLICY content_report_send ON myvault.content_reports FOR INSERT
  WITH CHECK (reporter_id = myvault.current_user_id()
    AND status = 'open' AND handled_by IS NULL AND handled_at IS NULL
    AND kind = 'activity'
    AND reported_id IS NOT NULL
    AND reported_id = (SELECT f.user_id FROM myvault.activity_for_report(target_id) f));
CREATE POLICY content_report_handle ON myvault.content_reports FOR UPDATE
  USING (myvault.is_moderator())
  WITH CHECK (myvault.is_moderator() AND handled_by = myvault.current_user_id());

CREATE POLICY report_moderator_read ON myvault.message_reports FOR SELECT
  USING (myvault.is_moderator());
CREATE POLICY report_moderator_handle ON myvault.message_reports FOR UPDATE
  USING (myvault.is_moderator())
  WITH CHECK (myvault.is_moderator() AND handled_by = myvault.current_user_id());

-- Compte actif : un compte suspendu ne peut plus rien publier ni écrire.
-- Politiques restrictives : elles s'ajoutent aux règles existantes.
CREATE POLICY account_active ON myvault.messages AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));
CREATE POLICY account_active ON myvault.conversations AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));
CREATE POLICY account_active ON myvault.activities AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));
CREATE POLICY account_active_update ON myvault.activities AS RESTRICTIVE FOR UPDATE
  USING (NOT myvault.is_suspended(myvault.current_user_id()))
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));
CREATE POLICY account_active ON myvault.activity_reactions AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));
CREATE POLICY account_active_update ON myvault.activity_reactions AS RESTRICTIVE FOR UPDATE
  USING (NOT myvault.is_suspended(myvault.current_user_id()))
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));
CREATE POLICY account_active ON myvault.pokes AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));
CREATE POLICY account_active ON myvault.friendships AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['moderators', 'suspensions', 'hidden_content', 'content_reports'] LOOP
    EXECUTE format('CREATE POLICY backup_read ON myvault.%I FOR SELECT TO %I USING (true)', t, current_user);
  END LOOP;
  -- Le propriétaire de la base nomme ou retire les modérateurs (en SQL).
  EXECUTE format('CREATE POLICY owner_manage ON myvault.moderators TO %I USING (true) WITH CHECK (true)', current_user);
END;
$$;

-- Le propriétaire du site est le premier modérateur (s'il a déjà un compte).
INSERT INTO myvault.moderators(user_id)
  SELECT p.user_id FROM myvault.profiles p WHERE p.handle = 'slaytthd'
  ON CONFLICT DO NOTHING;

REVOKE ALL ON myvault.moderators, myvault.suspensions, myvault.hidden_content,
  myvault.content_reports FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.is_moderator() FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.is_suspended(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.activity_for_report(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.moderation_queue(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.moderation_suspended() FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON myvault.suspensions, myvault.hidden_content TO myvault_authapp;
GRANT SELECT, INSERT ON myvault.content_reports TO myvault_authapp;
GRANT UPDATE (status, handled_by, handled_at) ON myvault.content_reports, myvault.message_reports
  TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.is_moderator() TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.is_suspended(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.activity_for_report(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.moderation_queue(integer) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.moderation_suspended() TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (16);
COMMIT;
