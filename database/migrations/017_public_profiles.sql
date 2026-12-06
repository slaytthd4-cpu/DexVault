-- À appliquer avec le propriétaire de myvault_v2.
-- Profils publics (docs/COMMUNAUTE.md, « Brique Profils publics ») : bio,
-- Pokémon préféré, carte Graal, vitrine de cartes, bannière, « Qui peut voir
-- mon profil ? » et abonnements (Suivre).
--
-- - profiles : six colonnes. profile_visibility vaut « friends » par défaut :
--   rien ne change pour les comptes existants.
-- - follows : qui suit qui. Chaque joueur ne voit que les lignes qui le
--   concernent ; on ne suit qu'un joueur dont on voit le profil ; un compte
--   suspendu ne peut plus suivre (politique restrictive « account_active »).
-- - profile_visible() : le compte connecté peut-il voir ce profil ? Jamais en
--   cas de blocage (dans un sens ou l'autre), ni un compte suspendu.
-- - profile_card() (interne, non accordée au site) : le profil et ses
--   chiffres, calculés à partir de la collection enregistrée (cartes,
--   doublons, extensions, souhaits ; valeur seulement si le joueur l'a
--   accepté ; rien si la collection est privée). Jamais la collection
--   elle-même, l'e-mail, les prix d'achat ni les notes.
-- - player_profile(), player_by_handle() : lecture par un joueur connecté.
-- - public_profile() : lecture sans compte, seulement des profils « Tout le
--   monde ».
-- - Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte.
--   Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;
ALTER TABLE myvault.profiles
  ADD COLUMN profile_visibility text NOT NULL DEFAULT 'friends'
    CHECK (profile_visibility IN ('friends', 'players', 'public')),
  ADD COLUMN bio text NOT NULL DEFAULT '' CHECK (length(bio) <= 160),
  ADD COLUMN favorite_pokemon text NOT NULL DEFAULT ''
    CHECK (length(favorite_pokemon) <= 30),
  ADD COLUMN grail_card_id text CHECK (
    grail_card_id IS NULL OR (length(grail_card_id) <= 120
      AND grail_card_id ~ '^[A-Za-z0-9]([A-Za-z0-9._!-]|%3F)*$'
      AND position('..' IN grail_card_id) = 0)
  ),
  ADD COLUMN showcase_cards text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(showcase_cards) <= 4
      AND length(array_to_string(showcase_cards, '')) <= 480),
  ADD COLUMN banner text NOT NULL DEFAULT 'jardin'
    CHECK (banner ~ '^[a-z][a-z-]{1,39}$');

CREATE TABLE myvault.follows (
  follower_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  followed_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);
CREATE INDEX follows_followed_idx ON myvault.follows(followed_id);

-- Le compte connecté peut-il voir ce profil ? Le sien ; sinon un joueur qui a
-- un pseudo, sans blocage entre eux, pas suspendu, et qui a choisi « Tous les
-- joueurs », « Tout le monde », ou « Mes amis » quand ils sont amis.
CREATE FUNCTION myvault.profile_visible(target uuid)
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
        AND (p.profile_visibility IN ('players', 'public')
          OR myvault.are_friends(target, myvault.current_user_id()))))
$$;

-- Profil et chiffres d'un joueur (usage interne : les fonctions ci-dessous
-- vérifient d'abord qui le lit).
CREATE TYPE myvault.player_card AS (
  user_id uuid, display_name text, handle text, avatar_card_id text,
  bio text, favorite_pokemon text, grail_card_id text, showcase_cards text[],
  showcase text[], banner text, profile_visibility text, member_since timestamptz,
  followers integer, following integer, i_follow boolean, friends boolean,
  collection_open boolean, copies integer, doubles integer, sets integer,
  wishes integer, value_cents bigint
);

CREATE FUNCTION myvault.profile_card(target uuid)
RETURNS SETOF myvault.player_card
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT u.id, u.display_name, p.handle, p.avatar_card_id,
    p.bio, p.favorite_pokemon, p.grail_card_id, p.showcase_cards,
    p.showcase, p.banner, p.profile_visibility, u.created_at,
    (SELECT count(*)::int FROM myvault.follows f
      WHERE f.followed_id = u.id
        AND NOT EXISTS (SELECT 1 FROM myvault.blocks b
          WHERE (b.blocker_id = u.id AND b.blocked_id = f.follower_id)
             OR (b.blocker_id = f.follower_id AND b.blocked_id = u.id))),
    (SELECT count(*)::int FROM myvault.follows f
      WHERE f.follower_id = u.id
        AND NOT EXISTS (SELECT 1 FROM myvault.blocks b
          WHERE (b.blocker_id = u.id AND b.blocked_id = f.followed_id)
             OR (b.blocker_id = f.followed_id AND b.blocked_id = u.id))),
    EXISTS (SELECT 1 FROM myvault.follows f
      WHERE f.follower_id = myvault.current_user_id() AND f.followed_id = u.id),
    myvault.current_user_id() IS NOT NULL
      AND myvault.are_friends(u.id, myvault.current_user_id()),
    p.collection_visibility <> 'private',
    st.copies, st.doubles, st.sets, wl.wishes,
    CASE WHEN p.show_value AND p.collection_visibility <> 'private' THEN
      (SELECT v.value_cents FROM myvault.value_history v
        WHERE v.owner_id = u.id ORDER BY v.day DESC LIMIT 1)
    END
  FROM myvault.users u
  JOIN myvault.profiles p ON p.user_id = u.id
  LEFT JOIN myvault.collection_snapshots s ON s.owner_id = u.id
  LEFT JOIN LATERAL (
    SELECT coalesce(sum(g.n), 0)::int AS copies,
      coalesce(sum(greatest(g.n - 1, 0)), 0)::int AS doubles,
      count(DISTINCT regexp_replace(g.card, '-[^-]+$', ''))::int AS sets
    FROM (
      SELECT c->>'cardId' AS card, lower(btrim(coalesce(c->>'variant', ''))) AS variant,
        sum(CASE WHEN jsonb_typeof(c->'qty') = 'number' AND (c->>'qty')::numeric >= 1
          THEN least(floor((c->>'qty')::numeric), 100000) ELSE 1 END) AS n
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.content->'cards') = 'array'
        THEN s.content->'cards' ELSE '[]'::jsonb END) c
      WHERE jsonb_typeof(c->'cardId') = 'string'
      GROUP BY 1, 2
    ) g
  ) st ON p.collection_visibility <> 'private'
  LEFT JOIN LATERAL (
    SELECT count(DISTINCT e->>'cardId')::int AS wishes
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.content->'wishes') = 'array'
      THEN s.content->'wishes' ELSE '[]'::jsonb END) l
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l->'entries') = 'array'
      THEN l->'entries' ELSE '[]'::jsonb END) e
    WHERE jsonb_typeof(e->'cardId') = 'string'
  ) wl ON p.collection_visibility <> 'private'
  WHERE u.id = target
$$;

-- Profil d'un joueur, pour le compte connecté (rien s'il ne peut pas le voir).
CREATE FUNCTION myvault.player_profile(target uuid)
RETURNS SETOF myvault.player_card
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT c.* FROM myvault.profile_card(target) c WHERE myvault.profile_visible(target)
$$;

-- Identifiant d'un joueur par son pseudo, s'il est visible du compte connecté.
CREATE FUNCTION myvault.player_by_handle(wanted text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT p.user_id FROM myvault.profiles p
  WHERE p.handle = lower(btrim(wanted)) AND myvault.profile_visible(p.user_id)
$$;

-- Profil « Tout le monde », pour un visiteur sans compte. Ni abonnement ni
-- amitié : seulement le profil et ses chiffres.
CREATE FUNCTION myvault.public_profile(wanted text)
RETURNS SETOF myvault.player_card
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT c.* FROM myvault.profiles p
  CROSS JOIN LATERAL myvault.profile_card(p.user_id) c
  WHERE p.handle = lower(btrim(wanted))
    AND p.profile_visibility = 'public'
    AND NOT myvault.is_suspended(p.user_id)
$$;

ALTER TABLE myvault.follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.follows FORCE ROW LEVEL SECURITY;
CREATE POLICY follow_read ON myvault.follows FOR SELECT
  USING (myvault.current_user_id() IN (follower_id, followed_id));
CREATE POLICY follow_add ON myvault.follows FOR INSERT
  WITH CHECK (follower_id = myvault.current_user_id()
    AND followed_id <> myvault.current_user_id()
    AND myvault.profile_visible(followed_id));
CREATE POLICY follow_remove ON myvault.follows FOR DELETE
  USING (myvault.current_user_id() IN (follower_id, followed_id));
CREATE POLICY account_active ON myvault.follows AS RESTRICTIVE FOR INSERT
  WITH CHECK (NOT myvault.is_suspended(myvault.current_user_id()));

DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.follows FOR SELECT TO %I USING (true)', current_user);
END;
$$;

REVOKE ALL ON myvault.follows FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.profile_visible(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.profile_card(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.player_profile(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.player_by_handle(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.public_profile(text) FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON myvault.follows TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.profile_visible(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.player_profile(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.player_by_handle(text) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.public_profile(text) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (17);
COMMIT;
