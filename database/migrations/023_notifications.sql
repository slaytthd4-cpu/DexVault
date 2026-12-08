-- À appliquer avec le propriétaire de la base.
-- Notifications de l'Espace Commu (cloche à côté des messages) : elles ne sont
-- pas stockées à part, elles sont lues dans ce qui existe déjà (j'aime et
-- réponses sur mes publications, nouveaux abonnés, @mentions), sur 30 jours,
-- avec les mêmes règles de visibilité que le reste (blocages, suspensions,
-- contenus masqués, liste des comptes d'essai). « Nouveau » = plus récent que
-- la dernière ouverture de la page Notifications.
BEGIN;

ALTER TABLE myvault.post_likes
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE myvault.profiles
  ADD COLUMN notifications_seen_at timestamptz;

CREATE FUNCTION myvault.my_notifications(allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH mine AS (
    SELECT myvault.current_user_id() AS id,
      (SELECT p.handle FROM myvault.profiles p
        WHERE p.user_id = myvault.current_user_id()) AS handle,
      coalesce((SELECT p.notifications_seen_at FROM myvault.profiles p
        WHERE p.user_id = myvault.current_user_id()), '-infinity') AS seen_at
  ), events AS (
    SELECT 'like' AS kind, l.user_id AS actor, p.id AS post_id,
      left(p.body, 90) AS excerpt, l.created_at
    FROM mine, myvault.post_likes l
    JOIN myvault.posts p ON p.id = l.post_id
    WHERE p.author_id = mine.id AND l.user_id <> mine.id
      AND NOT myvault.post_hidden('post', p.id)
    UNION ALL
    SELECT 'reply', r.author_id, r.post_id, left(r.body, 90), r.created_at
    FROM mine, myvault.post_replies r
    JOIN myvault.posts p ON p.id = r.post_id
    WHERE p.author_id = mine.id AND r.author_id <> mine.id
      AND NOT myvault.post_hidden('reply', r.id)
      AND NOT myvault.post_hidden('post', p.id)
    UNION ALL
    SELECT 'follow', f.follower_id, NULL, '', f.created_at
    FROM mine, myvault.follows f
    WHERE f.followed_id = mine.id
    UNION ALL
    SELECT 'mention', p.author_id, p.id, left(p.body, 90), p.created_at
    FROM mine, myvault.posts p
    WHERE mine.handle IS NOT NULL AND p.author_id <> mine.id
      AND p.created_at >= now() - interval '30 days'
      AND p.body ~* ('(^|[^a-z0-9_])@' || mine.handle || '([^a-z0-9_]|$)')
      AND myvault.post_visible(p.id, allowed_handles)
  ), visible AS (
    SELECT e.kind, e.post_id, e.excerpt, e.created_at, pr AS profile,
      u.display_name, e.created_at > mine.seen_at AS fresh
    FROM mine, events e
    JOIN myvault.profiles pr ON pr.user_id = e.actor
    JOIN myvault.users u ON u.id = e.actor
    WHERE myvault.explore_reader_allowed(allowed_handles)
      AND e.created_at >= now() - interval '30 days'
      AND myvault.post_actor_visible(e.actor, allowed_handles)
    ORDER BY e.created_at DESC
    LIMIT 60
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'kind', v.kind,
        'actor', myvault.explore_collector_json(v.profile, v.display_name, false),
        'postId', v.post_id,
        'excerpt', v.excerpt,
        'at', v.created_at,
        'fresh', v.fresh) ORDER BY v.created_at DESC) FROM visible v), '[]'::jsonb),
    'unread', (SELECT count(*) FROM visible v WHERE v.fresh))
$$;

REVOKE ALL ON FUNCTION myvault.my_notifications(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.my_notifications(text[]) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (23);
COMMIT;
