-- À appliquer avec le propriétaire de la base.
-- @mentions (audit M2) : le téléphone ne sonne plus que pour un joueur
-- @mentionné qui suit l'auteur de la publication. Les autres voient toujours
-- la mention dans la cloche (my_notifications ne change pas).
-- event_push_targets() est remplacée à l'identique, avec cette condition en
-- plus pour 'mention' ; 'reply', 'trade_review' et 'legit_review' ne changent pas.
-- Aucune donnée existante n'est modifiée.
BEGIN;

CREATE OR REPLACE FUNCTION myvault.event_push_targets(event_kind text, event_ref uuid, allowed_handles text[] DEFAULT NULL)
RETURNS TABLE (endpoint text, p256dh text, auth text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH me AS (SELECT myvault.current_user_id() AS id), targets AS (
    SELECT p.author_id AS target FROM me, myvault.post_replies r
      JOIN myvault.posts p ON p.id = r.post_id
      WHERE event_kind = 'reply' AND r.id = event_ref AND r.author_id = me.id
    UNION
    SELECT t.target FROM (
      SELECT pr.user_id AS target FROM me, myvault.posts p
        JOIN myvault.profiles author ON author.user_id = p.author_id
        CROSS JOIN LATERAL (SELECT DISTINCT lower(m[1]) AS handle
          FROM regexp_matches(p.body, '(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]{3,20})(?![a-zA-Z0-9_])', 'g') m
          LIMIT 5) h
        JOIN myvault.profiles pr ON pr.handle = h.handle
        WHERE event_kind = 'mention' AND p.id = event_ref AND p.author_id = me.id
          AND (author.profile_visibility IN ('players', 'public')
            OR myvault.are_friends(p.author_id, pr.user_id))
          AND EXISTS (SELECT 1 FROM myvault.follows f
            WHERE f.follower_id = pr.user_id AND f.followed_id = p.author_id)) t
    UNION
    SELECT r.target_id FROM me, myvault.trade_reviews r
      WHERE event_kind = 'trade_review' AND r.trade_id = event_ref AND r.author_id = me.id
    UNION
    SELECT l.author_id FROM me, myvault.legit_reviews r
      JOIN myvault.legit_checks l ON l.id = r.check_id
      WHERE event_kind = 'legit_review' AND r.id = event_ref AND r.author_id = me.id
  )
  SELECT s.endpoint, s.p256dh, s.auth
  FROM me, targets t
  JOIN myvault.push_subscriptions s ON s.user_id = t.target
  JOIN myvault.profiles p ON p.user_id = t.target
  WHERE me.id IS NOT NULL AND t.target <> me.id
    AND NOT myvault.blocked_with(t.target)
    AND NOT myvault.is_suspended(t.target)
    AND (allowed_handles IS NULL OR p.handle = ANY(allowed_handles))
$$;

REVOKE ALL ON FUNCTION myvault.event_push_targets(text, uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.event_push_targets(text, uuid, text[]) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (42);
COMMIT;
