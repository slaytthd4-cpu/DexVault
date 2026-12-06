-- À appliquer avec le propriétaire de myvault_v2.
-- Publications volontaires, photos, réponses, J'aime et sondages. Les droits
-- de lecture suivent le profil, distinct de la confidentialité de la collection.
-- Le rôle du site accède aux tables par les fonctions ci-dessous. Le propriétaire
-- conserve l'accès pour la sauvegarde et l'exécution de ces fonctions.
BEGIN;

CREATE TABLE myvault.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('text', 'catch', 'booster', 'poll')),
  body text NOT NULL CHECK (length(body) <= 1000),
  cards text[] NOT NULL CHECK (cardinality(cards) <= 4),
  featured_card_id text CHECK (featured_card_id IS NULL OR featured_card_id = ANY(cards)),
  hashtags text[] NOT NULL CHECK (cardinality(hashtags) <= 12),
  options text[] NOT NULL CHECK (cardinality(options) <= 4),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'poll' AND cardinality(options) >= 2 AND body <> '')
    OR (kind <> 'poll' AND cardinality(options) = 0)),
  CHECK ((kind = 'booster') = (featured_card_id IS NOT NULL))
);
CREATE INDEX posts_recent_idx ON myvault.posts (created_at DESC, id DESC);
CREATE INDEX posts_author_recent_idx ON myvault.posts (author_id, created_at DESC, id DESC);
CREATE INDEX posts_hashtags_idx ON myvault.posts USING gin (hashtags);

CREATE TABLE myvault.post_photos (
  post_id uuid NOT NULL REFERENCES myvault.posts(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 2),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 4 AND 450000
    AND substring(bytes FROM 1 FOR 2) = decode('ffd8', 'hex')
    AND substring(bytes FROM octet_length(bytes) - 1 FOR 2) = decode('ffd9', 'hex')),
  PRIMARY KEY (post_id, position)
);

CREATE TABLE myvault.post_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES myvault.posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX post_replies_recent_idx ON myvault.post_replies (post_id, created_at DESC, id DESC);
CREATE INDEX post_replies_author_idx ON myvault.post_replies (author_id, created_at DESC);

CREATE TABLE myvault.post_likes (
  post_id uuid NOT NULL REFERENCES myvault.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX post_likes_user_idx ON myvault.post_likes (user_id);

CREATE TABLE myvault.post_votes (
  post_id uuid NOT NULL REFERENCES myvault.posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  choice integer NOT NULL CHECK (choice BETWEEN 1 AND 4),
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX post_votes_user_idx ON myvault.post_votes (user_id);

ALTER TABLE myvault.content_reports DROP CONSTRAINT content_reports_kind_check,
  ADD CONSTRAINT content_reports_kind_check CHECK (kind IN ('activity', 'post', 'reply', 'profile'));
ALTER TABLE myvault.hidden_content DROP CONSTRAINT hidden_content_kind_check,
  ADD CONSTRAINT hidden_content_kind_check CHECK (kind IN ('message', 'activity', 'post', 'reply', 'profile'));

-- Les pièces jointes signalées restent consultables par les modérateurs
-- même si l'auteur retire la publication entre-temps.
CREATE TABLE myvault.post_report_photos (
  report_id uuid NOT NULL REFERENCES myvault.content_reports(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 2),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 4 AND 450000),
  PRIMARY KEY (report_id, position)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['posts', 'post_photos', 'post_replies', 'post_likes',
    'post_votes', 'post_report_photos'] LOOP
    EXECUTE format('ALTER TABLE myvault.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE myvault.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_manage ON myvault.%I TO %I USING (true) WITH CHECK (true)', t, current_user);
    EXECUTE format('REVOKE ALL ON myvault.%I FROM PUBLIC', t);
  END LOOP;
  -- Les nouveaux types sont écrits par la fonction de signalement. L'ancienne
  -- politique d'envoi de nouveautés reste utilisable par le rôle du site.
  EXECUTE format('CREATE POLICY post_report_send ON myvault.content_reports FOR INSERT TO %I WITH CHECK (kind IN (''post'', ''reply'', ''profile''))', current_user);
  EXECUTE format('CREATE POLICY post_report_remove ON myvault.content_reports FOR DELETE TO %I USING (kind IN (''post'', ''reply'', ''profile''))', current_user);
  EXECUTE format('CREATE POLICY post_hidden_remove ON myvault.hidden_content FOR DELETE TO %I USING (kind IN (''post'', ''reply'', ''profile''))', current_user);
END
$$;

CREATE FUNCTION myvault.post_hidden(content_kind text, target uuid)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM myvault.hidden_content h
    WHERE h.kind = content_kind AND h.target_id = target)
$$;

CREATE OR REPLACE FUNCTION myvault.profile_visible(target uuid)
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
        AND NOT myvault.post_hidden('profile', target)
        AND (p.profile_visibility IN ('players', 'public')
          OR myvault.are_friends(target, myvault.current_user_id()))))
$$;

CREATE OR REPLACE FUNCTION myvault.public_profile(wanted text)
RETURNS SETOF myvault.player_card
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT c.* FROM myvault.profiles p
  CROSS JOIN LATERAL myvault.profile_card(p.user_id) c
  WHERE p.handle = lower(btrim(wanted))
    AND p.profile_visibility = 'public'
    AND NOT myvault.is_suspended(p.user_id)
    AND NOT myvault.post_hidden('profile', p.user_id)
    AND (myvault.current_user_id() IS NULL OR NOT myvault.blocked_with(p.user_id))
$$;

-- Ces fonctions internes sont exécutées avec la lecture du propriétaire, sous
-- l'identité de session transmise par current_user_id().
CREATE FUNCTION myvault.post_actor_visible(target uuid, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND NOT myvault.is_suspended(target)
    AND NOT myvault.blocked_with(target)
    AND NOT myvault.post_hidden('profile', target)
    AND EXISTS (SELECT 1 FROM myvault.profiles p
      WHERE p.user_id = target AND p.handle IS NOT NULL
        AND (allowed_handles IS NULL OR p.handle = ANY(allowed_handles)))
$$;

CREATE FUNCTION myvault.post_author_visible(target uuid, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.post_actor_visible(target, allowed_handles) AND myvault.profile_visible(target)
$$;

CREATE FUNCTION myvault.post_visible(target uuid, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM myvault.posts p WHERE p.id = target
    AND myvault.post_author_visible(p.author_id, allowed_handles)
    AND NOT myvault.post_hidden('post', p.id))
$$;

CREATE FUNCTION myvault.post_reply_visible(item myvault.post_replies, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.post_author_visible(item.author_id, allowed_handles)
    AND NOT myvault.post_hidden('reply', item.id)
$$;

CREATE FUNCTION myvault.post_author(target uuid)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', u.id, 'displayName', u.display_name,
    'handle', p.handle, 'avatarCardId', p.avatar_card_id,
    'iFollow', EXISTS (SELECT 1 FROM myvault.follows f
      WHERE f.follower_id = myvault.current_user_id() AND f.followed_id = u.id))
  FROM myvault.users u JOIN myvault.profiles p ON p.user_id = u.id WHERE u.id = target
$$;

CREATE FUNCTION myvault.post_poll(item myvault.posts, allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object(
    'options', (SELECT jsonb_agg(jsonb_build_object('position', o.position, 'text', o.label,
      'votes', CASE WHEN state.show_results THEN coalesce(tally.total, 0) END) ORDER BY o.position)
      FROM unnest(item.options) WITH ORDINALITY AS o(label, position)
      LEFT JOIN (
        SELECT v.choice, count(*) AS total FROM myvault.post_votes v
        WHERE state.show_results AND v.post_id = item.id
          AND myvault.post_actor_visible(v.user_id, allowed_handles)
        GROUP BY v.choice
      ) tally ON tally.choice = o.position),
    'myVote', mine.choice, 'closesAt', item.created_at + interval '168 hours',
    'closed', state.closed, 'showResults', state.show_results)
  FROM (SELECT (SELECT v.choice FROM myvault.post_votes v
      WHERE v.post_id = item.id AND v.user_id = myvault.current_user_id()) AS choice) mine
  CROSS JOIN LATERAL (SELECT now() >= item.created_at + interval '168 hours' AS closed,
    now() >= item.created_at + interval '168 hours' OR mine.choice IS NOT NULL AS show_results) state
$$;

CREATE FUNCTION myvault.post_json(item myvault.posts, allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', item.id, 'kind', item.kind, 'body', item.body,
    'createdAt', item.created_at, 'author', myvault.post_author(item.author_id),
    'mine', item.author_id = myvault.current_user_id(), 'cards', item.cards,
    'highlightCardId', item.featured_card_id, 'hashtags', item.hashtags,
    'photoCount', (SELECT count(*) FROM myvault.post_photos m WHERE m.post_id = item.id),
    'liked', EXISTS (SELECT 1 FROM myvault.post_likes l
      WHERE l.post_id = item.id AND l.user_id = myvault.current_user_id()),
    'likes', (SELECT count(*) FROM myvault.post_likes l
      WHERE l.post_id = item.id AND myvault.post_actor_visible(l.user_id, allowed_handles)),
    'replies', (SELECT count(*) FROM myvault.post_replies r
      WHERE r.post_id = item.id AND myvault.post_reply_visible(r, allowed_handles)),
    'poll', CASE WHEN item.kind = 'poll' THEN myvault.post_poll(item, allowed_handles) END)
$$;

CREATE FUNCTION myvault.post_feed(scope text, tag text, author uuid, before_at timestamptz,
  before_id uuid, page_size integer, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.post_json(p, allowed_handles) FROM myvault.posts p
    WHERE (before_at IS NULL OR (p.created_at, p.id) < (before_at, before_id))
      AND (tag IS NULL OR p.hashtags @> ARRAY[lower(normalize(tag))])
      AND (scope = 'all' OR (scope = 'author' AND p.author_id = author)
        OR (scope = 'following' AND (
          myvault.are_friends(p.author_id, myvault.current_user_id())
          OR EXISTS (SELECT 1 FROM myvault.follows f
            WHERE f.follower_id = myvault.current_user_id() AND f.followed_id = p.author_id))))
      AND myvault.post_author_visible(p.author_id, allowed_handles)
      AND NOT myvault.post_hidden('post', p.id)
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT least(greatest(page_size, 1), 51)
$$;

CREATE FUNCTION myvault.post_detail(target uuid, allowed_handles text[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.post_json(p, allowed_handles) FROM myvault.posts p
    WHERE p.id = target AND myvault.post_visible(p.id, allowed_handles)
$$;

CREATE FUNCTION myvault.post_replies(target uuid, before_at timestamptz, before_id uuid,
  page_size integer, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  PERFORM myvault.post_require_visible(target, allowed_handles);
  RETURN QUERY
  SELECT jsonb_build_object('id', r.id, 'body', r.body, 'createdAt', r.created_at,
    'author', myvault.post_author(r.author_id), 'mine', r.author_id = myvault.current_user_id())
  FROM (
    SELECT r.* FROM myvault.post_replies r WHERE r.post_id = target
      AND (before_at IS NULL OR (r.created_at, r.id) < (before_at, before_id))
      AND myvault.post_reply_visible(r, allowed_handles)
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT least(greatest(page_size, 1), 51)
  ) r
  ORDER BY r.created_at DESC, r.id DESC;
END
$$;

CREATE FUNCTION myvault.post_photo(target uuid, wanted_position integer, allowed_handles text[] DEFAULT NULL)
RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT m.bytes FROM myvault.post_photos m
    WHERE m.post_id = target AND m.position = wanted_position
      AND myvault.post_visible(m.post_id, allowed_handles)
$$;

CREATE FUNCTION myvault.post_contact_free(value text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT normalize(value, NFKC) !~* '(\m[a-z][a-z0-9+.-]*://|\m(https?|ftp):[[:space:]]*/|www\.|\m[a-z0-9-]+\.([a-z]{2}|com|net|org|biz|xyz|shop|link|online|store|app|dev|info|social|pro|live|chat)\M)'
    AND normalize(value, NFKC) !~* '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}'
    AND normalize(value, NFKC) !~ '(\m[0-9]([[:space:].()-]*[0-9]){9,}\M|(^|[^[:alnum:]])(\+|00)[0-9]([[:space:].()-]*[0-9]){7,}\M)'
$$;

CREATE FUNCTION myvault.post_require_actor()
RETURNS uuid
LANGUAGE plpgsql STABLE
SET search_path = myvault, pg_catalog
AS $$
DECLARE actor uuid := myvault.current_user_id();
BEGIN
  IF actor IS NULL OR myvault.is_suspended(actor) THEN
    RAISE EXCEPTION 'Compte inactif' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM myvault.profiles p
    WHERE p.user_id = actor AND p.handle IS NOT NULL) THEN
    RAISE EXCEPTION 'Choisis d’abord un pseudo.' USING ERRCODE = '22023';
  END IF;
  RETURN actor;
END
$$;

CREATE FUNCTION myvault.post_require_visible(target uuid, allowed_handles text[])
RETURNS void
LANGUAGE plpgsql STABLE
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF NOT myvault.post_visible(target, allowed_handles) THEN
    RAISE EXCEPTION 'Publication indisponible.' USING ERRCODE = 'P0002';
  END IF;
END
$$;

CREATE FUNCTION myvault.post_create(body text, kind text, card_ids text[], featured_card_id text,
  options text[], photos bytea[])
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  new_post uuid;
  clean_body text := btrim(coalesce(body, ''));
  selected_cards text[] := coalesce(card_ids, '{}'::text[]);
  poll_options text[] := coalesce(options, '{}'::text[]);
  selected_photos bytea[] := coalesce(photos, '{}'::bytea[]);
  post_tags text[];
BEGIN
  IF kind IS NULL OR kind NOT IN ('text', 'catch', 'booster', 'poll')
    OR length(clean_body) > 1000 OR NOT myvault.post_contact_free(clean_body)
    OR cardinality(selected_cards) > 4 OR cardinality(selected_photos) > 2
    OR (array_ndims(selected_cards) IS NOT NULL AND array_ndims(selected_cards) <> 1)
    OR (array_ndims(selected_photos) IS NOT NULL AND array_ndims(selected_photos) <> 1)
    OR (array_ndims(poll_options) IS NOT NULL AND array_ndims(poll_options) <> 1)
    OR (SELECT count(DISTINCT card) FROM unnest(selected_cards) AS card) <> cardinality(selected_cards)
    OR EXISTS (SELECT 1 FROM unnest(selected_cards) AS card
      WHERE length(card) > 120 OR card !~ '^[A-Za-z0-9]([A-Za-z0-9._!-]|%3F)*$'
        OR position('..' IN card) > 0)
    OR (featured_card_id IS NOT NULL AND NOT (featured_card_id = ANY(selected_cards)))
    OR ((kind = 'booster') <> (featured_card_id IS NOT NULL))
    OR (kind = 'catch' AND cardinality(selected_cards) = 0 AND cardinality(selected_photos) = 0)
    OR (clean_body = '' AND cardinality(selected_cards) = 0 AND cardinality(selected_photos) = 0)
    OR EXISTS (SELECT 1 FROM unnest(selected_photos) AS bytes
      WHERE bytes IS NULL OR octet_length(bytes) NOT BETWEEN 4 AND 450000
        OR substring(bytes FROM 1 FOR 2) <> decode('ffd8', 'hex')
        OR substring(bytes FROM octet_length(bytes) - 1 FOR 2) <> decode('ffd9', 'hex'))
    OR (kind <> 'poll' AND cardinality(poll_options) <> 0) THEN
    RAISE EXCEPTION 'Publication non valide.' USING ERRCODE = '22023';
  END IF;
  IF kind = 'poll' AND (clean_body = '' OR cardinality(poll_options) NOT BETWEEN 2 AND 4
    OR (SELECT count(DISTINCT lower(normalize(btrim(value)))) FROM unnest(poll_options) AS value)
      <> cardinality(poll_options)
    OR EXISTS (SELECT 1 FROM unnest(poll_options) AS value
      WHERE length(btrim(value)) NOT BETWEEN 1 AND 80 OR NOT myvault.post_contact_free(value))) THEN
    RAISE EXCEPTION 'Sondage non valide.' USING ERRCODE = '22023';
  END IF;
  SELECT ARRAY(SELECT q.tag FROM (
    SELECT lower(normalize(m.parts[2])) AS tag, min(m.position) AS first_position
    FROM regexp_matches(normalize(clean_body), '(^|[^[:alnum:]_#])#([[:alnum:]_]{1,40})(?![[:alnum:]_])', 'g')
      WITH ORDINALITY AS m(parts, position)
    GROUP BY 1
  ) q ORDER BY q.first_position LIMIT 12) INTO post_tags;

  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 18));
  IF (SELECT count(*) FROM myvault.posts p
    WHERE p.author_id = actor AND p.created_at >= now() - interval '1 hour') >= 12 THEN
    RAISE EXCEPTION 'Tu as publié trop de fois cette heure.' USING ERRCODE = '54000';
  END IF;

  INSERT INTO myvault.posts (author_id, kind, body, cards, featured_card_id, hashtags, options)
  VALUES (actor, kind, clean_body, selected_cards, featured_card_id, post_tags,
    ARRAY(SELECT btrim(option) FROM unnest(poll_options) AS option))
  RETURNING id INTO new_post;
  INSERT INTO myvault.post_photos (post_id, position, bytes)
    SELECT new_post, p.position, p.bytes FROM unnest(selected_photos) WITH ORDINALITY AS p(bytes, position);
  RETURN new_post;
END
$$;

CREATE FUNCTION myvault.post_reply(target uuid, body text, allowed_handles text[] DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  clean_body text := btrim(coalesce(body, ''));
  new_reply uuid;
BEGIN
  PERFORM myvault.post_require_visible(target, allowed_handles);
  IF length(clean_body) NOT BETWEEN 1 AND 500 OR NOT myvault.post_contact_free(clean_body) THEN
    RAISE EXCEPTION 'Réponse non valide.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 18));
  IF (SELECT count(*) FROM myvault.post_replies r
    WHERE r.author_id = actor AND r.created_at >= now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'Tu as envoyé trop de réponses cette heure.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO myvault.post_replies (post_id, author_id, body)
    VALUES (target, actor, clean_body) RETURNING id INTO new_reply;
  RETURN new_reply;
END
$$;

CREATE FUNCTION myvault.post_like(target uuid, liked boolean, allowed_handles text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE actor uuid := myvault.post_require_actor();
BEGIN
  PERFORM myvault.post_require_visible(target, allowed_handles);
  IF liked THEN
    INSERT INTO myvault.post_likes (post_id, user_id) VALUES (target, actor) ON CONFLICT DO NOTHING;
  ELSIF liked IS FALSE THEN
    DELETE FROM myvault.post_likes l WHERE l.post_id = target AND l.user_id = actor;
  ELSE
    RAISE EXCEPTION 'Action non valide.' USING ERRCODE = '22023';
  END IF;
END
$$;

CREATE FUNCTION myvault.post_vote(target uuid, choice integer, allowed_handles text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE actor uuid := myvault.post_require_actor();
BEGIN
  PERFORM myvault.post_require_visible(target, allowed_handles);
  IF choice IS NULL OR NOT EXISTS (SELECT 1 FROM myvault.posts p
    WHERE p.id = target AND p.kind = 'poll' AND choice BETWEEN 1 AND cardinality(p.options)
      AND now() < p.created_at + interval '168 hours') THEN
    RAISE EXCEPTION 'Ce sondage n’accepte pas ce vote.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO myvault.post_votes (post_id, user_id, choice)
    VALUES (target, actor, choice) ON CONFLICT DO NOTHING;
  IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM myvault.post_votes v
    WHERE v.post_id = target AND v.user_id = actor AND v.choice = post_vote.choice) THEN
    RAISE EXCEPTION 'Tu as déjà voté.' USING ERRCODE = '23505';
  END IF;
END
$$;

CREATE FUNCTION myvault.post_remove(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  DELETE FROM myvault.posts p WHERE p.id = target AND p.author_id = myvault.current_user_id();
  RETURN FOUND;
END
$$;

CREATE FUNCTION myvault.post_remove_reply(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  DELETE FROM myvault.post_replies r WHERE r.id = target AND r.author_id = myvault.current_user_id();
  RETURN FOUND;
END
$$;

CREATE FUNCTION myvault.new_content_report(kind text, target uuid, reason text,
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

  CASE kind
    WHEN 'post' THEN
      SELECT p.author_id, concat_ws(E'\n', nullif(p.body, ''),
        nullif(array_to_string(p.cards, ', '), ''), nullif(array_to_string(p.options, ' · '), ''),
        CASE WHEN EXISTS (SELECT 1 FROM myvault.post_photos m WHERE m.post_id = p.id)
          THEN 'Photo(s) jointe(s)' END)
      INTO reported, snippet FROM myvault.posts p
        WHERE p.id = target AND myvault.post_visible(p.id, allowed_handles);
    WHEN 'reply' THEN
      SELECT r.author_id, r.body INTO reported, snippet FROM myvault.post_replies r
        WHERE r.id = target AND myvault.post_visible(r.post_id, allowed_handles)
          AND myvault.post_reply_visible(r, allowed_handles);
    WHEN 'profile' THEN
      SELECT p.user_id, concat_ws(E'\n', u.display_name, '@' || p.handle,
        nullif(p.bio, ''), nullif(p.favorite_pokemon, ''))
      INTO reported, snippet FROM myvault.profiles p JOIN myvault.users u ON u.id = p.user_id
        WHERE p.user_id = target AND myvault.post_author_visible(p.user_id, allowed_handles);
    ELSE
      RAISE EXCEPTION 'Type de signalement non valide.' USING ERRCODE = '22023';
  END CASE;
  IF reported IS NULL THEN
    RAISE EXCEPTION 'Contenu indisponible.' USING ERRCODE = 'P0002';
  END IF;
  IF reported = actor THEN
    RAISE EXCEPTION 'Tu ne peux pas signaler ton propre contenu.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 18));
  IF EXISTS (SELECT 1 FROM myvault.content_reports r WHERE r.reporter_id = actor
    AND r.kind = new_content_report.kind AND r.target_id = target) THEN
    RETURN QUERY SELECT reported, left(snippet, 1200), NULL::timestamptz, false;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM myvault.content_reports r WHERE r.reporter_id = actor
    AND r.kind IN ('post', 'reply', 'profile') AND r.created_at >= now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Tu as envoyé trop de signalements cette heure.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO myvault.content_reports AS r (reporter_id, reported_id, kind, target_id, reason, excerpt)
    VALUES (actor, reported, new_content_report.kind, target, new_content_report.reason, left(snippet, 1200))
    ON CONFLICT ON CONSTRAINT content_reports_reporter_id_kind_target_id_key DO NOTHING
    RETURNING r.id, r.created_at INTO report_id, report_created_at;
  IF report_id IS NOT NULL AND kind = 'post' THEN
    INSERT INTO myvault.post_report_photos (report_id, position, bytes)
      SELECT report_id, m.position, m.bytes FROM myvault.post_photos m WHERE m.post_id = target;
  END IF;
  RETURN QUERY SELECT reported, left(snippet, 1200), report_created_at, report_id IS NOT NULL;
END
$$;

CREATE FUNCTION myvault.post_report_photo(report_id uuid, wanted_position integer)
RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT m.bytes FROM myvault.post_report_photos m
    WHERE myvault.is_moderator() AND m.report_id = post_report_photo.report_id
      AND m.position = wanted_position
$$;

CREATE FUNCTION myvault.post_report_photo_count(report_id uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT count(*)::integer FROM myvault.post_report_photos m
    WHERE myvault.is_moderator() AND m.report_id = post_report_photo_count.report_id
$$;

-- Les signalements de ces nouveaux types et leurs copies de photos partent à
-- la suppression de leur auteur, avant le SET NULL de la migration 016.
CREATE FUNCTION myvault.remove_post_content()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  DELETE FROM myvault.hidden_content h WHERE h.kind = TG_ARGV[0] AND h.target_id = OLD.id;
  IF TG_ARGV[0] = 'profile' THEN
    DELETE FROM myvault.content_reports r WHERE r.reported_id = OLD.id
      AND r.kind IN ('post', 'reply', 'profile');
  END IF;
  RETURN OLD;
END
$$;

CREATE TRIGGER post_remove_account_content BEFORE DELETE ON myvault.users
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_post_content('profile');
CREATE TRIGGER post_remove_hidden AFTER DELETE ON myvault.posts
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_post_content('post');
CREATE TRIGGER post_reply_remove_hidden AFTER DELETE ON myvault.post_replies
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_post_content('reply');

REVOKE ALL ON FUNCTION
  myvault.post_hidden(text, uuid),
  myvault.post_actor_visible(uuid, text[]),
  myvault.post_author_visible(uuid, text[]),
  myvault.post_visible(uuid, text[]),
  myvault.post_reply_visible(myvault.post_replies, text[]),
  myvault.post_author(uuid),
  myvault.post_poll(myvault.posts, text[]),
  myvault.post_json(myvault.posts, text[]),
  myvault.post_contact_free(text),
  myvault.post_require_actor(),
  myvault.post_require_visible(uuid, text[]),
  myvault.remove_post_content()
FROM PUBLIC;

REVOKE ALL ON FUNCTION
  myvault.post_feed(text, text, uuid, timestamptz, uuid, integer, text[]),
  myvault.post_detail(uuid, text[]),
  myvault.post_replies(uuid, timestamptz, uuid, integer, text[]),
  myvault.post_photo(uuid, integer, text[]),
  myvault.post_create(text, text, text[], text, text[], bytea[]),
  myvault.post_reply(uuid, text, text[]),
  myvault.post_like(uuid, boolean, text[]),
  myvault.post_vote(uuid, integer, text[]),
  myvault.post_remove(uuid),
  myvault.post_remove_reply(uuid),
  myvault.new_content_report(text, uuid, text, text[]),
  myvault.post_report_photo(uuid, integer),
  myvault.post_report_photo_count(uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  myvault.post_feed(text, text, uuid, timestamptz, uuid, integer, text[]),
  myvault.post_detail(uuid, text[]),
  myvault.post_replies(uuid, timestamptz, uuid, integer, text[]),
  myvault.post_photo(uuid, integer, text[]),
  myvault.post_create(text, text, text[], text, text[], bytea[]),
  myvault.post_reply(uuid, text, text[]),
  myvault.post_like(uuid, boolean, text[]),
  myvault.post_vote(uuid, integer, text[]),
  myvault.post_remove(uuid),
  myvault.post_remove_reply(uuid),
  myvault.new_content_report(text, uuid, text, text[]),
  myvault.post_report_photo(uuid, integer),
  myvault.post_report_photo_count(uuid)
TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (18);
COMMIT;
