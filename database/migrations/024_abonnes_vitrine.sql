-- À appliquer avec le propriétaire de la base.
-- Vitrine à 6 cartes et abonnés réciproques (docs/COMMUNAUTE.md, « Abonnés
-- et vitrine »).
--
-- - Vitrine du profil : 6 cartes au plus (4 avant).
-- - Plus d'« amis » : deux joueurs qui se suivent l'un l'autre (abonnés
--   réciproques) ont les droits qu'avaient deux amis : profil « Abonnés »,
--   collection en lecture seule, messages « Mes abonnés », fil, coucou.
--   myvault.are_friends() garde son nom (toutes les fonctions l'appellent)
--   mais vérifie désormais les deux abonnements.
-- - Suivre : tout joueur qui a un pseudo, sans blocage entre vous, ni
--   suspendu ni masqué, même si son profil est réservé à ses abonnés (on le
--   suit alors par son @pseudo exact : il te voit dans ses abonnés et peut te
--   suivre en retour, comme une demande).
-- - follow_list() : abonnés ou abonnements d'un profil que l'on peut voir.
--   Dans la liste d'un autre joueur, seulement les profils que l'on peut voir.
-- - Les profils (pseudo, avatar) restent lisibles entre deux comptes liés,
--   maintenant par un abonnement dans un sens ou l'autre.
-- - Les amitiés existantes deviennent deux abonnements ; une demande en
--   attente devient un abonnement de celui qui l'avait envoyée. La table
--   friendships n'est plus utilisée par le site (gardée telle quelle).
BEGIN;
ALTER TABLE myvault.profiles DROP CONSTRAINT profiles_showcase_cards_check;
ALTER TABLE myvault.profiles ADD CONSTRAINT profiles_showcase_cards_check
  CHECK (cardinality(showcase_cards) <= 6
    AND length(array_to_string(showcase_cards, '')) <= 720);

-- Abonnés réciproques : chacun suit l'autre.
CREATE OR REPLACE FUNCTION myvault.are_friends(a uuid, b uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT a <> b
    AND EXISTS (SELECT 1 FROM myvault.follows f
      WHERE f.follower_id = a AND f.followed_id = b)
    AND EXISTS (SELECT 1 FROM myvault.follows f
      WHERE f.follower_id = b AND f.followed_id = a)
$$;

-- Le compte connecté peut-il suivre ce joueur ?
CREATE FUNCTION myvault.can_follow(target uuid)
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
    AND NOT myvault.post_hidden('profile', target)
$$;

DROP POLICY follow_add ON myvault.follows;
CREATE POLICY follow_add ON myvault.follows FOR INSERT
  WITH CHECK (follower_id = myvault.current_user_id()
    AND myvault.can_follow(followed_id));

-- Abonnés (« followers ») ou abonnements (« following ») d'un profil visible,
-- du plus récent au plus ancien. i_follow / follows_me : par rapport au
-- compte connecté.
CREATE FUNCTION myvault.follow_list(target uuid, which text)
RETURNS TABLE (user_id uuid, display_name text, handle text,
  avatar_card_id text, i_follow boolean, follows_me boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT u.id, u.display_name, p.handle, p.avatar_card_id,
    EXISTS (SELECT 1 FROM myvault.follows x
      WHERE x.follower_id = myvault.current_user_id() AND x.followed_id = u.id),
    EXISTS (SELECT 1 FROM myvault.follows x
      WHERE x.follower_id = u.id AND x.followed_id = myvault.current_user_id())
  FROM myvault.follows f
  JOIN myvault.users u ON u.id = CASE WHEN which = 'followers'
    THEN f.follower_id ELSE f.followed_id END
  JOIN myvault.profiles p ON p.user_id = u.id
  WHERE which IN ('followers', 'following')
    AND myvault.profile_visible(target)
    AND (CASE WHEN which = 'followers' THEN f.followed_id ELSE f.follower_id END) = target
    AND p.handle IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM myvault.blocks b
      WHERE (b.blocker_id = target AND b.blocked_id = u.id)
         OR (b.blocker_id = u.id AND b.blocked_id = target))
    AND NOT myvault.blocked_with(u.id)
    AND NOT myvault.is_suspended(u.id)
    AND (target = myvault.current_user_id()
      OR u.id = myvault.current_user_id()
      OR myvault.profile_visible(u.id))
  ORDER BY f.created_at DESC, u.id
  LIMIT 2000
$$;

-- Collection d'un abonné réciproque qui l'a ouverte, en lecture seule.
CREATE OR REPLACE FUNCTION myvault.friend_collection(friend uuid)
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
    AND myvault.are_friends(friend, myvault.current_user_id())
$$;

-- Notifications sur le téléphone : seulement entre deux comptes liés par un
-- abonnement (dans un sens ou l'autre).
CREATE OR REPLACE FUNCTION myvault.push_targets(target uuid)
RETURNS TABLE (endpoint text, p256dh text, auth text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT s.endpoint, s.p256dh, s.auth
  FROM myvault.push_subscriptions s
  WHERE s.user_id = target
    AND myvault.current_user_id() IS NOT NULL
    AND target <> myvault.current_user_id()
    AND EXISTS (SELECT 1 FROM myvault.follows f
      WHERE (f.follower_id = myvault.current_user_id() AND f.followed_id = target)
         OR (f.followed_id = myvault.current_user_id() AND f.follower_id = target))
$$;

-- Profils lisibles : le sien, ceux des comptes liés par un abonnement (dans
-- un sens ou l'autre) et ceux qu'on a bloqués (pour pouvoir les débloquer).
DROP POLICY linked_profiles ON myvault.profiles;
CREATE POLICY linked_profiles ON myvault.profiles FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM myvault.follows f
      WHERE (f.follower_id = myvault.current_user_id() AND f.followed_id = user_id)
         OR (f.followed_id = myvault.current_user_id() AND f.follower_id = user_id))
    OR EXISTS (SELECT 1 FROM myvault.blocks b
      WHERE b.blocker_id = myvault.current_user_id() AND b.blocked_id = user_id)
  );

-- Les amitiés deviennent des abonnements. Le propriétaire écrit ici pour tous
-- les comptes : la sécurité par ligne est levée le temps de la copie.
ALTER TABLE myvault.follows NO FORCE ROW LEVEL SECURITY;
INSERT INTO myvault.follows(follower_id, followed_id, created_at)
  SELECT requester_id, addressee_id, coalesce(accepted_at, created_at)
  FROM myvault.friendships
  UNION ALL
  SELECT addressee_id, requester_id, coalesce(accepted_at, created_at)
  FROM myvault.friendships WHERE status = 'accepted'
ON CONFLICT DO NOTHING;
ALTER TABLE myvault.follows FORCE ROW LEVEL SECURITY;

REVOKE ALL ON FUNCTION myvault.can_follow(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.follow_list(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.can_follow(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.follow_list(uuid, text) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (24);
COMMIT;
