-- À appliquer avec le propriétaire de myvault_v2.
-- Communauté, brique 1 (docs/COMMUNAUTE.md) : fil d'actu des amis,
-- réactions et « Coucou ! ».
--
-- - activities : les nouveautés d'un joueur (cartes ajoutées, regroupées par
--   jour ; badges ; extensions complétées). Chaque compte n'écrit et ne lit
--   directement que les siennes.
-- - activity_reactions : une réaction (👏 🔥 😍) par joueur et par nouveauté,
--   seulement sur une nouveauté qu'il a le droit de voir.
-- - pokes : « Coucou ! » entre deux amis acceptés. Visibles des deux joueurs.
-- - community_feed() : le fil du compte connecté. Rend ses nouveautés et
--   celles de ses amis acceptés dont la collection est ouverte (« Mes amis »
--   ou « Mes amis et mon lien »), avec le nombre de réactions. Exécutée avec
--   les droits de lecture du propriétaire (aucune écriture).
-- - Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte.
--   Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;
CREATE TABLE myvault.activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('cards', 'badge')),
  -- « cards:2026-12-04 » (un jour), « f:collector:2 », « x:vintage », « s:sv01 ».
  key text NOT NULL CHECK (key ~ '^[A-Za-z0-9:._-]{3,80}$'),
  data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(data) < 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, key)
);
CREATE INDEX activities_recent_idx ON myvault.activities(updated_at DESC);
CREATE INDEX activities_user_idx ON myvault.activities(user_id, updated_at DESC);

CREATE TABLE myvault.activity_reactions (
  activity_id uuid NOT NULL REFERENCES myvault.activities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('bravo', 'feu', 'coeur')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (activity_id, user_id)
);
CREATE INDEX activity_reactions_user_idx ON myvault.activity_reactions(user_id);

CREATE TABLE myvault.pokes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  to_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_id <> to_id)
);
CREATE INDEX pokes_to_idx ON myvault.pokes(to_id, created_at DESC);
CREATE INDEX pokes_from_idx ON myvault.pokes(from_id, to_id, created_at DESC);

-- Deux comptes amis (demande acceptée) ?
CREATE FUNCTION myvault.are_friends(a uuid, b uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM myvault.friendships f
    WHERE f.status = 'accepted'
      AND LEAST(f.requester_id, f.addressee_id) = LEAST(a, b)
      AND GREATEST(f.requester_id, f.addressee_id) = GREATEST(a, b))
$$;

-- Le compte connecté peut-il voir cette nouveauté ? La sienne, ou celle d'un
-- ami accepté dont la collection est ouverte.
CREATE FUNCTION myvault.activity_visible(activity uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM myvault.activities a
    JOIN myvault.profiles p ON p.user_id = a.user_id
    WHERE a.id = activity
      AND myvault.current_user_id() IS NOT NULL
      AND (a.user_id = myvault.current_user_id()
        OR (p.collection_visibility IN ('friends', 'link')
          AND myvault.are_friends(a.user_id, myvault.current_user_id()))))
$$;

ALTER TABLE myvault.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.activities FORCE ROW LEVEL SECURITY;
CREATE POLICY own_activities ON myvault.activities
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());

ALTER TABLE myvault.activity_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.activity_reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_reactions ON myvault.activity_reactions
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id()
    AND myvault.activity_visible(activity_id));

ALTER TABLE myvault.pokes ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.pokes FORCE ROW LEVEL SECURITY;
CREATE POLICY poke_read ON myvault.pokes FOR SELECT
  USING (myvault.current_user_id() IN (from_id, to_id));
CREATE POLICY poke_send ON myvault.pokes FOR INSERT
  WITH CHECK (from_id = myvault.current_user_id()
    AND myvault.are_friends(from_id, to_id));
CREATE POLICY poke_forget ON myvault.pokes FOR DELETE
  USING (myvault.current_user_id() IN (from_id, to_id));

-- Fil du compte connecté : nouveautés plus anciennes que « before », au plus
-- « max_rows » (50 au maximum), des 90 derniers jours. Pour chaque nouveauté :
-- l'auteur (nom, pseudo, avatar), s'il montre sa valeur, le nombre de chaque
-- réaction, la réaction du compte connecté et, sur ses propres nouveautés
-- seulement, les noms de ceux qui ont réagi.
CREATE FUNCTION myvault.community_feed(before timestamptz, max_rows integer)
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
    AND (a.user_id = myvault.current_user_id()
      OR (p.collection_visibility IN ('friends', 'link')
        AND myvault.are_friends(a.user_id, myvault.current_user_id())))
  ORDER BY a.updated_at DESC, a.id
  LIMIT LEAST(GREATEST(max_rows, 1), 50)
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['activities', 'activity_reactions', 'pokes'] LOOP
    EXECUTE format('CREATE POLICY backup_read ON myvault.%I FOR SELECT TO %I USING (true)', t, current_user);
  END LOOP;
END;
$$;
REVOKE ALL ON myvault.activities, myvault.activity_reactions, myvault.pokes FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.are_friends(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.activity_visible(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.community_feed(timestamptz, integer) FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.activities, myvault.activity_reactions TO myvault_authapp;
GRANT SELECT, INSERT, DELETE ON myvault.pokes TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.are_friends(uuid, uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.activity_visible(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.community_feed(timestamptz, integer) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (14);
COMMIT;
