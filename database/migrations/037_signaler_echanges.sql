-- À appliquer avec le propriétaire de la base.
-- Signaler un échange (audit du 9 décembre 2026) : les propositions publiques
-- « Je propose / Je cherche » (trade_offers) et les avis étoilés après un
-- échange (trade_reviews) peuvent être signalés, et la modération peut les
-- masquer, comme une annonce du Marché ou un avis d'authentification.
-- - trade_reviews reçoit un identifiant (id) pour être visé par un
--   signalement ; les avis existants en reçoivent un automatiquement.
-- - Deux nouveaux types de signalement : 'trade_offer' et 'trade_review'.
-- - Un contenu masqué disparaît du fil Échanges, du profil, de la note
--   moyenne et de la cloche des notifications.
-- - trade_report() : mêmes règles que legit_report (migration 029).
-- Aucune autre donnée existante n'est modifiée.
BEGIN;

ALTER TABLE myvault.trade_reviews
  ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;

-- Les deux types s'ajoutent à la liste en place, relue dans la contrainte.
-- Depuis la migration 029, elle est écrite en tableau ('{activity,legit,…}') :
-- on lit donc les mots entre apostrophes comme entre accolades et virgules.
DO $$
DECLARE
  t record;
  kinds text[];
BEGIN
  FOR t IN SELECT * FROM (VALUES ('content_reports', 'content_reports_kind_check'),
    ('hidden_content', 'hidden_content_kind_check')) AS v(tbl, con) LOOP
    SELECT array_agg(DISTINCT m[1] ORDER BY m[1]) INTO kinds
      FROM pg_constraint c
      CROSS JOIN LATERAL regexp_matches(pg_get_constraintdef(c.oid), '[''{,]([a-z_]+)(?=[''},])', 'g') AS m
      WHERE c.conname = t.con AND c.conrelid = format('myvault.%I', t.tbl)::regclass;
    kinds := ARRAY(SELECT DISTINCT k FROM unnest(coalesce(kinds, '{}') || ARRAY['trade_offer', 'trade_review']) AS k ORDER BY k);
    EXECUTE format('ALTER TABLE myvault.%I DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK (kind = ANY (%L::text[]))',
      t.tbl, t.con, t.con, kinds);
  END LOOP;
  EXECUTE format('CREATE POLICY trade_report_send ON myvault.content_reports FOR INSERT TO %I WITH CHECK (kind IN (''trade_offer'', ''trade_review''))', current_user);
  EXECUTE format('CREATE POLICY trade_report_remove ON myvault.content_reports FOR DELETE TO %I USING (kind IN (''trade_offer'', ''trade_review''))', current_user);
  EXECUTE format('CREATE POLICY trade_hidden_remove ON myvault.hidden_content FOR DELETE TO %I USING (kind IN (''trade_offer'', ''trade_review''))', current_user);
END
$$;

-- Proposition masquée par la modération : plus visible de personne.
CREATE OR REPLACE FUNCTION myvault.trade_offer_visible(item myvault.trade_offers, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND NOT myvault.post_hidden('trade_offer', item.id)
    AND (item.author_id = myvault.current_user_id()
      OR myvault.post_author_visible(item.author_id, allowed_handles))
$$;

-- Note d'un joueur, sans les avis masqués.
CREATE OR REPLACE FUNCTION myvault.trade_rating(target uuid, allowed_handles text[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object(
    'count', count(r.*),
    'average', round(avg(r.stars), 1),
    'bars', jsonb_build_array(
      count(*) FILTER (WHERE r.stars = 5), count(*) FILTER (WHERE r.stars = 4),
      count(*) FILTER (WHERE r.stars = 3), count(*) FILTER (WHERE r.stars = 2),
      count(*) FILTER (WHERE r.stars = 1)))
  FROM myvault.trade_reviews r
  WHERE r.target_id = target
    AND NOT myvault.post_hidden('trade_review', r.id)
    AND (target = myvault.current_user_id()
      OR myvault.post_actor_visible(target, allowed_handles))
$$;

-- Avis reçus par un joueur, sans les avis masqués ; « id » pour signaler.
CREATE OR REPLACE FUNCTION myvault.trade_reviews_of(target uuid, before_at timestamptz,
  before_author uuid, page_size integer, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', r.id, 'tradeId', r.trade_id, 'stars', r.stars, 'body', r.body,
    'createdAt', r.created_at, 'author', myvault.post_author(r.author_id),
    'give', to_jsonb(CASE WHEN t.proposer_id = r.author_id THEN t.give_ids ELSE t.want_ids END),
    'want', to_jsonb(CASE WHEN t.proposer_id = r.author_id THEN t.want_ids ELSE t.give_ids END))
  FROM myvault.trade_reviews r
  JOIN myvault.trades t ON t.id = r.trade_id
  WHERE r.target_id = target
    AND NOT myvault.post_hidden('trade_review', r.id)
    AND (target = myvault.current_user_id()
      OR myvault.post_actor_visible(target, allowed_handles))
    AND (r.author_id = myvault.current_user_id()
      OR myvault.post_actor_visible(r.author_id, allowed_handles))
    AND (before_at IS NULL OR (r.created_at, r.author_id) < (before_at, before_author))
  ORDER BY r.created_at DESC, r.author_id DESC
  LIMIT least(greatest(page_size, 1), 51)
$$;

-- Cloche : un avis masqué n'apparaît plus (le reste est inchangé, migration 036).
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
      AND NOT myvault.post_hidden('trade_review', r.id)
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

-- Signaler une proposition ('trade_offer') ou un avis ('trade_review') :
-- mêmes règles que legit_report (migration 029).
CREATE FUNCTION myvault.trade_report(kind text, target uuid, reason text,
  allowed_handles text[] DEFAULT NULL)
RETURNS TABLE (reported_id uuid, excerpt text, created_at timestamptz, saved boolean)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  reported uuid;
  snippet text;
  report_id uuid;
  report_created_at timestamptz;
BEGIN
  IF reason IS NULL OR reason NOT IN ('harcelement', 'arnaque', 'choquant', 'spam', 'autre') THEN
    RAISE EXCEPTION 'Motif de signalement non valide.' USING ERRCODE = '22023';
  END IF;
  IF kind = 'trade_offer' THEN
    SELECT o.author_id, concat_ws(E'\n', '[Échange] Propose : ' || array_to_string(o.give_ids, ', ')
      || ' · Cherche : ' || array_to_string(o.want_ids, ', '), nullif(o.body, ''))
    INTO reported, snippet FROM myvault.trade_offers o
      WHERE o.id = target AND myvault.trade_offer_visible(o, allowed_handles);
  ELSIF kind = 'trade_review' THEN
    SELECT r.author_id, concat_ws(E'\n', '[Avis après un échange] ' || r.stars || '/5', nullif(r.body, ''))
    INTO reported, snippet FROM myvault.trade_reviews r
      WHERE r.id = target AND NOT myvault.post_hidden('trade_review', r.id)
        AND (r.target_id = myvault.current_user_id()
          OR myvault.post_actor_visible(r.target_id, allowed_handles))
        AND (r.author_id = myvault.current_user_id()
          OR myvault.post_actor_visible(r.author_id, allowed_handles));
  ELSE
    RAISE EXCEPTION 'Type de signalement non valide.' USING ERRCODE = '22023';
  END IF;
  IF reported IS NULL THEN
    RAISE EXCEPTION 'Contenu indisponible.' USING ERRCODE = 'P0002';
  END IF;
  IF reported = actor THEN
    RAISE EXCEPTION 'Tu ne peux pas signaler ton propre contenu.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 18));
  IF EXISTS (SELECT 1 FROM myvault.content_reports r WHERE r.reporter_id = actor
    AND r.kind = trade_report.kind AND r.target_id = target) THEN
    RETURN QUERY SELECT reported, left(snippet, 1200), NULL::timestamptz, false;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM myvault.content_reports r WHERE r.reporter_id = actor
    AND r.kind <> 'activity'
    AND r.created_at >= now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Tu as envoyé trop de signalements cette heure.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO myvault.content_reports AS r (reporter_id, reported_id, kind, target_id, reason, excerpt)
    VALUES (actor, reported, trade_report.kind, target, trade_report.reason, left(snippet, 1200))
    ON CONFLICT ON CONSTRAINT content_reports_reporter_id_kind_target_id_key DO NOTHING
    RETURNING r.id, r.created_at INTO report_id, report_created_at;
  RETURN QUERY SELECT reported, left(snippet, 1200), report_created_at, report_id IS NOT NULL;
END
$$;

-- Ménage : contenus masqués d'une proposition ou d'un avis retiré ;
-- signalements visant un compte supprimé (comme en 029).
CREATE FUNCTION myvault.remove_trade_content()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF TG_ARGV[0] = 'account' THEN
    DELETE FROM myvault.content_reports r WHERE r.reported_id = OLD.id
      AND r.kind IN ('trade_offer', 'trade_review');
  ELSE
    DELETE FROM myvault.hidden_content h WHERE h.kind = TG_ARGV[0] AND h.target_id = OLD.id;
  END IF;
  RETURN OLD;
END
$$;

CREATE TRIGGER trade_remove_account_content BEFORE DELETE ON myvault.users
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_trade_content('account');
CREATE TRIGGER trade_offer_remove_hidden AFTER DELETE ON myvault.trade_offers
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_trade_content('trade_offer');
CREATE TRIGGER trade_review_remove_hidden AFTER DELETE ON myvault.trade_reviews
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_trade_content('trade_review');

REVOKE ALL ON FUNCTION myvault.remove_trade_content() FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.trade_report(text, uuid, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.trade_report(text, uuid, text, text[]) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (37);
COMMIT;
