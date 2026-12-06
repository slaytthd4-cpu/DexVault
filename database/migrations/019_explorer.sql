-- À appliquer avec le propriétaire de myvault_v2.
-- Explorer lit uniquement les profils et publications visibles de la session.
-- Le partage d'un double est un choix indépendant de la visibilité de la
-- collection. Le site ne reçoit que les profils ayant activé ce partage pour
-- lesquels il existe au moins deux exemplaires de la carte dans une version.
BEGIN;

CREATE TABLE myvault.explorer_doubles_opt_ins (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE
);

ALTER TABLE myvault.explorer_doubles_opt_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.explorer_doubles_opt_ins FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY owner_manage ON myvault.explorer_doubles_opt_ins TO %I USING (true) WITH CHECK (true)', current_user);
END
$$;
REVOKE ALL ON myvault.explorer_doubles_opt_ins FROM PUBLIC;

-- Les fonctions d'Explorer reçoivent la liste de test du serveur. Une liste
-- vide n'autorise aucun profil, tandis que NULL est l'ouverture à tous.
CREATE FUNCTION myvault.explore_reader_allowed(allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL AND (
    allowed_handles IS NULL OR EXISTS (SELECT 1 FROM myvault.profiles p
      WHERE p.user_id = myvault.current_user_id() AND p.handle = ANY(allowed_handles))
  )
$$;

CREATE FUNCTION myvault.explore_collector_json(profile myvault.profiles, display_name text, with_tastes boolean DEFAULT true)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', profile.user_id, 'handle', profile.handle,
    'displayName', CASE WHEN myvault.post_contact_free(display_name) THEN display_name ELSE profile.handle END,
    'avatarCardId', profile.avatar_card_id)
    || CASE WHEN with_tastes THEN jsonb_build_object(
      'favoritePokemon', CASE WHEN myvault.post_contact_free(profile.favorite_pokemon)
        THEN profile.favorite_pokemon ELSE '' END,
      'grailCardId', profile.grail_card_id) ELSE '{}'::jsonb END
$$;

CREATE FUNCTION myvault.explore_dashboard(allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH visible_posts AS MATERIALIZED (
    SELECT p.id, p.created_at, p.kind, p.hashtags, p.cards
    FROM myvault.posts p
    WHERE p.created_at BETWEEN now() - interval '168 hours' AND now()
      AND myvault.explore_reader_allowed(allowed_handles)
      AND myvault.post_author_visible(p.author_id, allowed_handles)
      AND NOT myvault.post_hidden('post', p.id)
  ), popular_tags AS (
    SELECT tag, count(*) AS total
    FROM visible_posts p CROSS JOIN LATERAL unnest(p.hashtags) AS t(tag)
    GROUP BY tag ORDER BY total DESC, tag LIMIT 8
  ), popular_cards AS (
    SELECT card_id, count(*) AS total
    FROM visible_posts p CROSS JOIN LATERAL unnest(p.cards) AS c(card_id)
    GROUP BY card_id ORDER BY total DESC, card_id LIMIT 8
  ), catches AS (
    SELECT p.id, p.created_at, (
      SELECT count(*) FROM myvault.post_likes l WHERE l.post_id = p.id
        AND myvault.post_actor_visible(l.user_id, allowed_handles)
    ) AS likes
    FROM visible_posts p
    WHERE p.kind IN ('catch', 'booster') AND p.created_at >= now() - interval '24 hours'
    ORDER BY likes DESC, p.created_at DESC, p.id DESC LIMIT 6
  ), suggestions AS (
    SELECT p AS profile, p.handle, u.display_name,
      CASE WHEN own.favorite_pokemon <> '' AND lower(normalize(own.favorite_pokemon))
        = lower(normalize(p.favorite_pokemon)) AND myvault.post_contact_free(p.favorite_pokemon)
        THEN 4 ELSE 0 END
      + CASE WHEN own.grail_card_id = p.grail_card_id THEN 3 ELSE 0 END
      + (SELECT count(DISTINCT card_id) FROM unnest(p.showcase_cards) AS c(card_id)
        WHERE card_id = ANY(own.showcase_cards)) AS score
    FROM myvault.profiles own
    CROSS JOIN myvault.profiles p
    JOIN myvault.users u ON u.id = p.user_id
    WHERE myvault.explore_reader_allowed(allowed_handles)
      AND own.user_id = myvault.current_user_id() AND p.user_id <> own.user_id
      AND myvault.post_author_visible(p.user_id, allowed_handles)
      AND NOT EXISTS (SELECT 1 FROM myvault.follows f
        WHERE f.follower_id = own.user_id AND f.followed_id = p.user_id)
  )
  SELECT jsonb_build_object(
    'hashtags', coalesce((
      SELECT jsonb_agg(jsonb_build_object('tag', tag, 'count', total) ORDER BY total DESC, tag)
      FROM popular_tags), '[]'::jsonb),
    'cards', coalesce((
      SELECT jsonb_agg(jsonb_build_object('cardId', card_id, 'count', total)
        ORDER BY total DESC, card_id)
      FROM popular_cards), '[]'::jsonb),
    'catches', coalesce((
      SELECT jsonb_agg(myvault.post_json(p, allowed_handles)
        ORDER BY r.likes DESC, r.created_at DESC, r.id DESC)
      FROM catches r JOIN myvault.posts p ON p.id = r.id), '[]'::jsonb),
    'collectors', coalesce((
      SELECT jsonb_agg(myvault.explore_collector_json(s.profile, s.display_name)
        ORDER BY s.score DESC, s.handle)
      FROM (SELECT * FROM suggestions WHERE score > 0 ORDER BY score DESC, handle LIMIT 6) s
    ), '[]'::jsonb)
  )
$$;

CREATE FUNCTION myvault.explore_search(term text, allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH query AS (
    SELECT lower(normalize(btrim(term))) AS value WHERE char_length(btrim(term)) BETWEEN 1 AND 70
      AND myvault.explore_reader_allowed(allowed_handles)
  ), needle AS (
    SELECT left(value, 1) AS prefix,
      CASE WHEN left(value, 1) IN ('#', '@') THEN substr(value, 2) ELSE value END AS value
    FROM query
  ), matched_tags AS MATERIALIZED (
    SELECT p.id, p.author_id, t.tag
    FROM needle q CROSS JOIN myvault.posts p
    CROSS JOIN LATERAL unnest(p.hashtags) AS t(tag)
    WHERE q.prefix <> '@' AND q.value <> '' AND strpos(tag, q.value) > 0
      AND p.created_at <= now()
  ), tags AS (
    SELECT m.tag, count(*) AS total FROM matched_tags m
    WHERE myvault.post_author_visible(m.author_id, allowed_handles)
      AND NOT myvault.post_hidden('post', m.id)
    GROUP BY m.tag ORDER BY total DESC, m.tag LIMIT 12
  ), collectors AS (
    SELECT p AS profile, p.handle, u.display_name, p.handle = q.value AS exact
    FROM needle q CROSS JOIN myvault.profiles p
    JOIN myvault.users u ON p.user_id = u.id
    WHERE q.prefix <> '#' AND q.value <> ''
      AND (strpos(p.handle, q.value) > 0 OR
        (q.prefix <> '@' AND myvault.post_contact_free(u.display_name)
          AND strpos(lower(normalize(u.display_name)), q.value) > 0))
      AND myvault.post_author_visible(p.user_id, allowed_handles)
    ORDER BY exact DESC, p.handle LIMIT 12
  )
  SELECT jsonb_build_object(
    'hashtags', coalesce((
      SELECT jsonb_agg(jsonb_build_object('tag', tag, 'count', total)
        ORDER BY total DESC, tag) FROM tags), '[]'::jsonb),
    'collectors', coalesce((
      SELECT jsonb_agg(myvault.explore_collector_json(c.profile, c.display_name)
        ORDER BY c.exact DESC, c.handle) FROM collectors c), '[]'::jsonb)
  )
$$;

CREATE FUNCTION myvault.explore_doubles(card text, allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH candidates AS MATERIALIZED (
    SELECT p AS profile, p.handle, u.display_name, p.user_id
    FROM myvault.explorer_doubles_opt_ins o
    JOIN myvault.profiles p ON p.user_id = o.user_id
    JOIN myvault.users u ON u.id = p.user_id
    WHERE p.user_id <> myvault.current_user_id()
      AND myvault.explore_reader_allowed(allowed_handles)
      AND myvault.post_author_visible(p.user_id, allowed_handles)
  ), shared_snapshots AS MATERIALIZED (
    SELECT c.profile, c.handle, c.display_name, s.content
    FROM candidates c JOIN myvault.collection_snapshots s ON s.owner_id = c.user_id
  ), holders AS (
    SELECT s.profile, s.handle, s.display_name FROM shared_snapshots s
    WHERE s.content @> jsonb_build_object('cards', jsonb_build_array(jsonb_build_object('cardId', card)))
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.content->'cards') = 'array'
          THEN s.content->'cards' ELSE '[]'::jsonb END) AS e(copy)
        WHERE e.copy->>'cardId' = card
        -- Les mêmes espaces qu'en JavaScript (Mes doubles), y compris insécables.
        GROUP BY lower(btrim(coalesce(nullif(e.copy->>'variant', ''), 'non précisée'),
          U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        HAVING sum(CASE WHEN jsonb_typeof(e.copy->'qty') = 'number' AND (e.copy->>'qty')::numeric >= 1
          THEN least(floor((e.copy->>'qty')::numeric), 100000) ELSE 1 END) >= 2
      )
    ORDER BY s.handle LIMIT 12
  )
  SELECT jsonb_build_object('collectors', coalesce((
    SELECT jsonb_agg(myvault.explore_collector_json(h.profile, h.display_name, false)
      ORDER BY h.handle) FROM holders h
  ), '[]'::jsonb))
$$;

CREATE FUNCTION myvault.explore_doubles_setting(enabled boolean DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.current_user_id();
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'Connecte-toi pour choisir qui peut trouver tes doubles.' USING ERRCODE = '42501';
  END IF;

  IF enabled IS TRUE THEN
    PERFORM myvault.post_require_actor();
    INSERT INTO myvault.explorer_doubles_opt_ins(user_id) VALUES (actor) ON CONFLICT DO NOTHING;
  ELSIF enabled IS FALSE THEN
    DELETE FROM myvault.explorer_doubles_opt_ins o WHERE o.user_id = actor;
  END IF;

  RETURN EXISTS (SELECT 1 FROM myvault.explorer_doubles_opt_ins o WHERE o.user_id = actor);
END
$$;

REVOKE ALL ON FUNCTION
  myvault.explore_reader_allowed(text[]),
  myvault.explore_collector_json(myvault.profiles, text, boolean),
  myvault.explore_dashboard(text[]),
  myvault.explore_search(text, text[]),
  myvault.explore_doubles(text, text[]),
  myvault.explore_doubles_setting(boolean)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  myvault.explore_dashboard(text[]),
  myvault.explore_search(text, text[]),
  myvault.explore_doubles(text, text[]),
  myvault.explore_doubles_setting(boolean)
TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (19);
COMMIT;
