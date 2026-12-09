-- À appliquer avec le propriétaire de la base.
-- Notifications complètes (cloche et téléphone), demande d'Evan du 9 décembre
-- 2026 :
-- - la cloche (my_notifications, migration 023) montre aussi les échanges
--   (proposition reçue, acceptée, refusée, clôturée par l'autre, avis reçu)
--   et l'Authentification (avis sur ma demande, fin du vote avec le verdict) ;
-- - trades.answered_at et trades.closed_by retiennent qui a répondu et clôturé,
--   et quand, pour l'afficher même après la clôture ;
-- - event_push_targets donne au site les appareils à prévenir d'une réponse,
--   d'une @mention, d'un avis d'échange ou d'un avis d'authentification. Le
--   destinataire est déduit de l'événement lui-même, écrit par le compte
--   connecté : le site ne peut pas viser un joueur au hasard.
BEGIN;

ALTER TABLE myvault.trades
  ADD COLUMN answered_at timestamptz,
  ADD COLUMN closed_by uuid REFERENCES myvault.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION myvault.trade_answer(target uuid, action text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  item myvault.trades;
BEGIN
  IF action IS NULL OR action NOT IN ('accept', 'refuse', 'cancel', 'close') THEN
    RAISE EXCEPTION 'Action non valide.' USING ERRCODE = '22023';
  END IF;
  UPDATE myvault.trades t SET
    status = CASE action WHEN 'accept' THEN 'accepted' WHEN 'refuse' THEN 'refused'
      WHEN 'cancel' THEN 'cancelled' ELSE 'closed' END,
    closed_at = CASE WHEN action = 'close' THEN now() END,
    answered_at = CASE WHEN action IN ('accept', 'refuse') THEN now() ELSE t.answered_at END,
    closed_by = CASE WHEN action = 'close' THEN actor END,
    updated_at = now()
  WHERE t.id = target
    AND NOT myvault.blocked_with(CASE WHEN t.proposer_id = actor THEN t.receiver_id ELSE t.proposer_id END)
    AND CASE action
      WHEN 'accept' THEN t.receiver_id = actor AND t.status = 'pending'
      WHEN 'refuse' THEN t.receiver_id = actor AND t.status = 'pending'
      WHEN 'cancel' THEN t.proposer_id = actor AND t.status = 'pending'
      ELSE actor IN (t.proposer_id, t.receiver_id) AND t.status = 'accepted' END
  RETURNING * INTO item;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN myvault.trade_json(item);
END
$$;

-- Même liste qu'avant (j'aime, réponses, abonnés, @mentions), plus les
-- échanges et l'Authentification. `ref` : la conversation de l'échange ou la
-- demande d'authentification ; `stars` : la note d'un avis ; `verdict` : 'ok',
-- 'fake' ou 'none' (personne n'a voté) à la fin d'un vote ; `cardId` : la
-- carte de la demande.
CREATE OR REPLACE FUNCTION myvault.my_notifications(allowed_handles text[])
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
      left(p.body, 90) AS excerpt, l.created_at,
      NULL::uuid AS ref, NULL::smallint AS stars, NULL::text AS verdict,
      NULL::text AS card_id
    FROM mine, myvault.post_likes l
    JOIN myvault.posts p ON p.id = l.post_id
    WHERE p.author_id = mine.id AND l.user_id <> mine.id
      AND NOT myvault.post_hidden('post', p.id)
    UNION ALL
    SELECT 'reply', r.author_id, r.post_id, left(r.body, 90), r.created_at,
      NULL, NULL, NULL, NULL
    FROM mine, myvault.post_replies r
    JOIN myvault.posts p ON p.id = r.post_id
    WHERE p.author_id = mine.id AND r.author_id <> mine.id
      AND NOT myvault.post_hidden('reply', r.id)
      AND NOT myvault.post_hidden('post', p.id)
    UNION ALL
    SELECT 'follow', f.follower_id, NULL, '', f.created_at, NULL, NULL, NULL, NULL
    FROM mine, myvault.follows f
    WHERE f.followed_id = mine.id
    UNION ALL
    SELECT 'mention', p.author_id, p.id, left(p.body, 90), p.created_at,
      NULL, NULL, NULL, NULL
    FROM mine, myvault.posts p
    WHERE mine.handle IS NOT NULL AND p.author_id <> mine.id
      AND p.created_at >= now() - interval '30 days'
      AND p.body ~* ('(^|[^a-z0-9_])@' || mine.handle || '([^a-z0-9_]|$)')
      AND myvault.post_visible(p.id, allowed_handles)
    UNION ALL
    -- Échanges : proposition reçue.
    SELECT 'trade', t.proposer_id, NULL, '', t.created_at,
      m.conversation_id, NULL, NULL, NULL
    FROM mine, myvault.trades t
    LEFT JOIN myvault.messages m ON m.id = t.message_id
    WHERE t.receiver_id = mine.id AND t.status <> 'cancelled'
    UNION ALL
    -- Ma proposition acceptée ou refusée.
    SELECT CASE WHEN t.status = 'refused' THEN 'trade_refused' ELSE 'trade_accepted' END,
      t.receiver_id, NULL, '',
      coalesce(t.answered_at, CASE WHEN t.status IN ('accepted', 'refused') THEN t.updated_at END),
      m.conversation_id, NULL, NULL, NULL
    FROM mine, myvault.trades t
    LEFT JOIN myvault.messages m ON m.id = t.message_id
    WHERE t.proposer_id = mine.id
      AND t.status IN ('accepted', 'refused', 'closed')
      AND (t.answered_at IS NOT NULL OR t.status IN ('accepted', 'refused'))
    UNION ALL
    -- Échange clôturé par l'autre joueur : je peux laisser un avis.
    SELECT 'trade_closed', t.closed_by, NULL, '', t.closed_at,
      m.conversation_id, NULL, NULL, NULL
    FROM mine, myvault.trades t
    LEFT JOIN myvault.messages m ON m.id = t.message_id
    WHERE mine.id IN (t.proposer_id, t.receiver_id)
      AND t.status = 'closed' AND t.closed_by IS NOT NULL AND t.closed_by <> mine.id
    UNION ALL
    -- Avis reçu après un échange.
    SELECT 'trade_review', r.author_id, NULL, left(r.body, 90), r.created_at,
      NULL, r.stars, NULL, NULL
    FROM mine, myvault.trade_reviews r
    WHERE r.target_id = mine.id
    UNION ALL
    -- Avis sur ma demande d'authentification.
    SELECT 'legit_review', r.author_id, NULL, left(r.body, 90), r.created_at,
      l.id, NULL, NULL, l.card_id
    FROM mine, myvault.legit_checks l
    JOIN myvault.legit_reviews r ON r.check_id = l.id
    WHERE l.author_id = mine.id AND r.author_id <> mine.id
      AND NOT myvault.post_hidden('legit', l.id)
      AND NOT myvault.post_hidden('legit_review', r.id)
    UNION ALL
    -- Fin du vote sur ma demande, avec le verdict (comme sur sa page :
    -- « Authentique » dès que la moitié des votes au moins le disent).
    SELECT 'legit_done', mine.id, NULL, left(l.card_name, 90), l.ends_at,
      l.id, NULL,
      CASE WHEN v.total = 0 THEN 'none' WHEN v.ok * 2 >= v.total THEN 'ok' ELSE 'fake' END,
      l.card_id
    FROM mine, myvault.legit_checks l
    CROSS JOIN LATERAL (SELECT count(*) AS total,
      count(*) FILTER (WHERE lv.verdict = 'ok') AS ok
      FROM myvault.legit_votes lv WHERE lv.check_id = l.id) v
    WHERE l.author_id = mine.id AND l.ends_at <= now()
      AND NOT myvault.post_hidden('legit', l.id)
  ), visible AS (
    SELECT e.kind, e.post_id, e.excerpt, e.created_at, e.ref, e.stars,
      e.verdict, e.card_id, pr AS profile, u.display_name,
      e.created_at > mine.seen_at AS fresh
    FROM mine, events e
    JOIN myvault.profiles pr ON pr.user_id = e.actor
    JOIN myvault.users u ON u.id = e.actor
    WHERE myvault.explore_reader_allowed(allowed_handles)
      AND e.created_at IS NOT NULL
      AND e.created_at >= now() - interval '30 days'
      AND (e.actor = mine.id OR myvault.post_actor_visible(e.actor, allowed_handles))
    ORDER BY e.created_at DESC
    LIMIT 60
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'kind', v.kind,
        'actor', myvault.explore_collector_json(v.profile, v.display_name, false),
        'postId', v.post_id,
        'excerpt', v.excerpt,
        'ref', v.ref,
        'stars', v.stars,
        'verdict', v.verdict,
        'cardId', v.card_id,
        'at', v.created_at,
        'fresh', v.fresh) ORDER BY v.created_at DESC) FROM visible v), '[]'::jsonb),
    'unread', (SELECT count(*) FROM visible v WHERE v.fresh))
$$;

-- Appareils à prévenir d'un événement que le compte connecté vient d'écrire :
-- 'reply' (ma réponse → l'auteur de la publication), 'mention' (ma
-- publication → les joueurs @mentionnés qui peuvent la lire, 5 au plus),
-- 'trade_review' (mon avis → le joueur noté), 'legit_review' (mon avis →
-- l'auteur de la demande). Jamais soi-même, ni un joueur bloqué dans un sens
-- ou l'autre, ni un compte hors de la liste d'essai.
CREATE FUNCTION myvault.event_push_targets(event_kind text, event_ref uuid, allowed_handles text[] DEFAULT NULL)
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
            OR myvault.are_friends(p.author_id, pr.user_id))) t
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

INSERT INTO myvault.schema_migrations(version) VALUES (36);
COMMIT;
