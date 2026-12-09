-- À appliquer avec le propriétaire de la base.
-- Authentification de cartes (Espace Commu, maquette validée) : un joueur
-- montre une carte (photo du recto et du verso obligatoires, gros plan
-- facultatif), la communauté vote « Authentique » ou « Contrefaçon » pendant
-- 24 h, 3 jours ou 7 jours, et donne son avis par écrit. Avis de joueurs, pas
-- une expertise. Les résultats restent cachés tant qu'on n'a pas voté (sauf
-- pour l'auteur et une fois le vote terminé) pour ne pas influencer le vote.
-- L'auteur ne vote pas sur sa propre carte, et un vote ne se change pas.
-- Visibilité, blocages, suspensions et liste des comptes d'essai suivent les
-- publications (migration 018). Une demande et un avis se signalent ; les
-- modérateurs voient les photos signalées. Le rôle du site n'accède aux
-- tables que par les fonctions ci-dessous.
BEGIN;

CREATE TABLE myvault.legit_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  card_id text NOT NULL CHECK (length(card_id) BETWEEN 1 AND 120),
  card_name text NOT NULL CHECK (length(btrim(card_name)) BETWEEN 1 AND 120),
  caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 500),
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > created_at AND ends_at <= created_at + interval '7 days')
);
CREATE INDEX legit_checks_recent_idx ON myvault.legit_checks (created_at DESC, id DESC);
CREATE INDEX legit_checks_author_idx ON myvault.legit_checks (author_id, created_at DESC, id DESC);

-- 1 = recto, 2 = verso, 3 = gros plan.
CREATE TABLE myvault.legit_photos (
  check_id uuid NOT NULL REFERENCES myvault.legit_checks(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 3),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 4 AND 450000
    AND substring(bytes FROM 1 FOR 2) = decode('ffd8', 'hex')
    AND substring(bytes FROM octet_length(bytes) - 1 FOR 2) = decode('ffd9', 'hex')),
  PRIMARY KEY (check_id, position)
);

CREATE TABLE myvault.legit_votes (
  check_id uuid NOT NULL REFERENCES myvault.legit_checks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  verdict text NOT NULL CHECK (verdict IN ('ok', 'fake')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (check_id, user_id)
);
CREATE INDEX legit_votes_user_idx ON myvault.legit_votes (user_id);

CREATE TABLE myvault.legit_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  check_id uuid NOT NULL REFERENCES myvault.legit_checks(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX legit_reviews_check_idx ON myvault.legit_reviews (check_id, created_at, id);
CREATE INDEX legit_reviews_author_idx ON myvault.legit_reviews (author_id, created_at DESC);

-- Deux nouveaux types de signalement : 'legit' (une demande) et
-- 'legit_review' (un avis). La liste en place est relue plutôt que réécrite :
-- d'autres migrations ajoutent leurs propres types, dans n'importe quel ordre.
DO $$
DECLARE
  t record;
  kinds text[];
BEGIN
  FOR t IN SELECT * FROM (VALUES ('content_reports', 'content_reports_kind_check'),
    ('hidden_content', 'hidden_content_kind_check')) AS v(tbl, con) LOOP
    SELECT array_agg(DISTINCT m[1] ORDER BY m[1]) INTO kinds
      FROM pg_constraint c
      CROSS JOIN LATERAL regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') AS m
      WHERE c.conname = t.con AND c.conrelid = format('myvault.%I', t.tbl)::regclass;
    kinds := ARRAY(SELECT DISTINCT k FROM unnest(coalesce(kinds, '{}') || ARRAY['legit', 'legit_review']) AS k ORDER BY k);
    EXECUTE format('ALTER TABLE myvault.%I DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK (kind = ANY (%L::text[]))',
      t.tbl, t.con, t.con, kinds);
  END LOOP;
END
$$;

-- Les copies de photos signalées : jusqu'à trois (recto, verso, gros plan).
DO $$
DECLARE con text;
BEGIN
  FOR con IN SELECT c.conname FROM pg_constraint c
    WHERE c.conrelid = 'myvault.post_report_photos'::regclass AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%position%' LOOP
    EXECUTE format('ALTER TABLE myvault.post_report_photos DROP CONSTRAINT %I', con);
  END LOOP;
  ALTER TABLE myvault.post_report_photos ADD CONSTRAINT post_report_photos_position_check
    CHECK (position BETWEEN 1 AND 3);
END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['legit_checks', 'legit_photos', 'legit_votes', 'legit_reviews'] LOOP
    EXECUTE format('ALTER TABLE myvault.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE myvault.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_manage ON myvault.%I TO %I USING (true) WITH CHECK (true)', t, current_user);
    EXECUTE format('REVOKE ALL ON myvault.%I FROM PUBLIC', t);
  END LOOP;
  EXECUTE format('CREATE POLICY legit_report_send ON myvault.content_reports FOR INSERT TO %I WITH CHECK (kind IN (''legit'', ''legit_review''))', current_user);
  EXECUTE format('CREATE POLICY legit_report_remove ON myvault.content_reports FOR DELETE TO %I USING (kind IN (''legit'', ''legit_review''))', current_user);
  EXECUTE format('CREATE POLICY legit_hidden_remove ON myvault.hidden_content FOR DELETE TO %I USING (kind IN (''legit'', ''legit_review''))', current_user);
END
$$;

CREATE FUNCTION myvault.legit_visible(item myvault.legit_checks, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND NOT myvault.post_hidden('legit', item.id)
    AND (item.author_id = myvault.current_user_id()
      OR myvault.post_author_visible(item.author_id, allowed_handles))
$$;

CREATE FUNCTION myvault.legit_review_visible(item myvault.legit_reviews, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT NOT myvault.post_hidden('legit_review', item.id)
    AND (item.author_id = myvault.current_user_id()
      OR myvault.post_author_visible(item.author_id, allowed_handles))
$$;

CREATE FUNCTION myvault.legit_json(item myvault.legit_checks, allowed_handles text[])
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  WITH state AS (
    SELECT now() >= item.ends_at AS closed,
      item.author_id = myvault.current_user_id() AS mine,
      (SELECT v.verdict FROM myvault.legit_votes v
        WHERE v.check_id = item.id AND v.user_id = myvault.current_user_id()) AS my_vote
  ), tally AS (
    SELECT count(*) FILTER (WHERE v.verdict = 'ok')::integer AS ok,
      count(*) FILTER (WHERE v.verdict = 'fake')::integer AS fake
    FROM myvault.legit_votes v WHERE v.check_id = item.id
  )
  SELECT jsonb_build_object('id', item.id, 'cardId', item.card_id,
    'cardName', item.card_name, 'caption', item.caption,
    'createdAt', item.created_at, 'endsAt', item.ends_at,
    'closed', state.closed, 'mine', state.mine, 'myVote', state.my_vote,
    'showResults', state.closed OR state.mine OR state.my_vote IS NOT NULL,
    'votes', tally.ok + tally.fake,
    'ok', CASE WHEN state.closed OR state.mine OR state.my_vote IS NOT NULL THEN tally.ok END,
    'fake', CASE WHEN state.closed OR state.mine OR state.my_vote IS NOT NULL THEN tally.fake END,
    'reviews', (SELECT count(*) FROM myvault.legit_reviews r
      WHERE r.check_id = item.id AND myvault.legit_review_visible(r, allowed_handles)),
    'author', myvault.post_author(item.author_id),
    'photoCount', (SELECT count(*) FROM myvault.legit_photos m WHERE m.check_id = item.id))
  FROM state, tally
$$;

-- Demandes, de la plus récente à la plus ancienne. scope : 'all' (celles des
-- autres joueurs, à voter) ou 'mine' (les miennes).
CREATE FUNCTION myvault.legit_feed(scope text, before_at timestamptz, before_id uuid,
  page_size integer, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.legit_json(l, allowed_handles) FROM myvault.legit_checks l
    WHERE (before_at IS NULL OR (l.created_at, l.id) < (before_at, before_id))
      AND (CASE WHEN scope = 'mine' THEN l.author_id = myvault.current_user_id()
        ELSE l.author_id <> myvault.current_user_id() END)
      AND myvault.legit_visible(l, allowed_handles)
    ORDER BY l.created_at DESC, l.id DESC
    LIMIT least(greatest(page_size, 1), 51)
$$;

CREATE FUNCTION myvault.legit_detail(target uuid, allowed_handles text[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.legit_json(l, allowed_handles) FROM myvault.legit_checks l
    WHERE l.id = target AND myvault.legit_visible(l, allowed_handles)
$$;

CREATE FUNCTION myvault.legit_photo(target uuid, wanted_position integer,
  allowed_handles text[] DEFAULT NULL)
RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT m.bytes FROM myvault.legit_photos m
    JOIN myvault.legit_checks l ON l.id = m.check_id
    WHERE m.check_id = target AND m.position = wanted_position
      AND myvault.legit_visible(l, allowed_handles)
$$;

-- Avis d'une demande, du plus ancien au plus récent, avec le vote de leur
-- auteur (pastille « ✅ Authentique », « ❌ Contrefaçon » ou « Pas voté »).
CREATE FUNCTION myvault.legit_reviews(target uuid, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', r.id, 'body', r.body, 'createdAt', r.created_at,
    'author', myvault.post_author(r.author_id),
    'mine', r.author_id = myvault.current_user_id(),
    'vote', (SELECT v.verdict FROM myvault.legit_votes v
      WHERE v.check_id = r.check_id AND v.user_id = r.author_id))
  FROM myvault.legit_reviews r
  JOIN myvault.legit_checks l ON l.id = r.check_id
  WHERE r.check_id = target AND myvault.legit_visible(l, allowed_handles)
    AND myvault.legit_review_visible(r, allowed_handles)
  ORDER BY r.created_at, r.id
  LIMIT 300
$$;

CREATE FUNCTION myvault.legit_require_visible(target uuid, allowed_handles text[])
RETURNS myvault.legit_checks
LANGUAGE plpgsql STABLE
SET search_path = myvault, pg_catalog
AS $$
DECLARE item myvault.legit_checks;
BEGIN
  SELECT * INTO item FROM myvault.legit_checks l WHERE l.id = target;
  IF item.id IS NULL OR NOT myvault.legit_visible(item, allowed_handles) THEN
    RAISE EXCEPTION 'Demande indisponible.' USING ERRCODE = 'P0002';
  END IF;
  RETURN item;
END
$$;

CREATE FUNCTION myvault.legit_create(card_id text, card_name text, caption text,
  duration_hours integer, photos bytea[])
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  clean_name text := btrim(coalesce(card_name, ''));
  clean_caption text := btrim(coalesce(caption, ''));
  selected_photos bytea[] := coalesce(photos, '{}'::bytea[]);
  new_check uuid;
BEGIN
  IF length(clean_name) NOT BETWEEN 1 AND 120
    OR length(clean_caption) > 500
    OR NOT myvault.post_contact_free(clean_caption)
    OR card_id IS NULL OR length(card_id) > 120
    OR card_id !~ '^[A-Za-z0-9]([A-Za-z0-9._!-]|%3F)*$' OR position('..' IN card_id) > 0
    OR duration_hours IS NULL OR duration_hours NOT IN (24, 72, 168)
    OR array_ndims(selected_photos) IS DISTINCT FROM 1
    OR cardinality(selected_photos) NOT BETWEEN 2 AND 3
    OR EXISTS (SELECT 1 FROM unnest(selected_photos) AS bytes
      WHERE bytes IS NULL OR octet_length(bytes) NOT BETWEEN 4 AND 450000
        OR substring(bytes FROM 1 FOR 2) <> decode('ffd8', 'hex')
        OR substring(bytes FROM octet_length(bytes) - 1 FOR 2) <> decode('ffd9', 'hex')) THEN
    RAISE EXCEPTION 'Demande non valide.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 29));
  IF (SELECT count(*) FROM myvault.legit_checks l
    WHERE l.author_id = actor AND l.created_at >= now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Tu as lancé trop d’authentifications aujourd’hui.' USING ERRCODE = '54000';
  END IF;

  INSERT INTO myvault.legit_checks (author_id, card_id, card_name, caption, ends_at)
  VALUES (actor, card_id, clean_name, clean_caption, now() + make_interval(hours => duration_hours))
  RETURNING id INTO new_check;
  INSERT INTO myvault.legit_photos (check_id, position, bytes)
    SELECT new_check, p.position, p.bytes
    FROM unnest(selected_photos) WITH ORDINALITY AS p(bytes, position);
  RETURN new_check;
END
$$;

-- Un vote par joueur, pas sur sa propre carte, avant la fin du vote. Le même
-- vote renvoyé deux fois ne change rien ; un autre vote est refusé.
CREATE FUNCTION myvault.legit_vote(target uuid, verdict text, allowed_handles text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  item myvault.legit_checks := myvault.legit_require_visible(target, allowed_handles);
BEGIN
  IF verdict IS NULL OR verdict NOT IN ('ok', 'fake') THEN
    RAISE EXCEPTION 'Vote non valide.' USING ERRCODE = '22023';
  END IF;
  IF item.author_id = actor THEN
    RAISE EXCEPTION 'Tu ne peux pas voter pour ta propre carte.' USING ERRCODE = '22023';
  END IF;
  IF now() >= item.ends_at THEN
    RAISE EXCEPTION 'Le vote est terminé.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO myvault.legit_votes (check_id, user_id, verdict)
    VALUES (target, actor, legit_vote.verdict) ON CONFLICT DO NOTHING;
  IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM myvault.legit_votes v
    WHERE v.check_id = target AND v.user_id = actor AND v.verdict = legit_vote.verdict) THEN
    RAISE EXCEPTION 'Tu as déjà voté.' USING ERRCODE = '23505';
  END IF;
END
$$;

CREATE FUNCTION myvault.legit_review(target uuid, body text, allowed_handles text[] DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  item myvault.legit_checks := myvault.legit_require_visible(target, allowed_handles);
  clean_body text := btrim(coalesce(body, ''));
  new_review uuid;
BEGIN
  IF length(clean_body) NOT BETWEEN 1 AND 500 OR NOT myvault.post_contact_free(clean_body) THEN
    RAISE EXCEPTION 'Avis non valide.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 29));
  IF (SELECT count(*) FROM myvault.legit_reviews r
    WHERE r.author_id = actor AND r.created_at >= now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'Tu as donné trop d’avis cette heure.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO myvault.legit_reviews (check_id, author_id, body)
    VALUES (item.id, actor, clean_body) RETURNING id INTO new_review;
  RETURN new_review;
END
$$;

CREATE FUNCTION myvault.legit_remove(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  DELETE FROM myvault.legit_checks l WHERE l.id = target AND l.author_id = myvault.current_user_id();
  RETURN FOUND;
END
$$;

CREATE FUNCTION myvault.legit_remove_review(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  DELETE FROM myvault.legit_reviews r WHERE r.id = target AND r.author_id = myvault.current_user_id();
  RETURN FOUND;
END
$$;

-- Signaler une demande ('legit') ou un avis ('legit_review') : mêmes règles
-- que new_content_report (migration 018) ; les photos d'une demande sont
-- copiées pour les modérateurs.
CREATE FUNCTION myvault.legit_report(kind text, target uuid, reason text,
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
  IF kind = 'legit' THEN
    SELECT l.author_id, concat_ws(E'\n', '[Authentification] ' || l.card_name || ' (' || l.card_id || ')',
      nullif(l.caption, ''), 'Photo(s) jointe(s)')
    INTO reported, snippet FROM myvault.legit_checks l
      WHERE l.id = target AND myvault.legit_visible(l, allowed_handles);
  ELSIF kind = 'legit_review' THEN
    SELECT r.author_id, '[Avis sur une authentification] ' || r.body
    INTO reported, snippet FROM myvault.legit_reviews r
      JOIN myvault.legit_checks l ON l.id = r.check_id
      WHERE r.id = target AND myvault.legit_visible(l, allowed_handles)
        AND myvault.legit_review_visible(r, allowed_handles);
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
    AND r.kind = legit_report.kind AND r.target_id = target) THEN
    RETURN QUERY SELECT reported, left(snippet, 1200), NULL::timestamptz, false;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM myvault.content_reports r WHERE r.reporter_id = actor
    AND r.kind IN ('post', 'reply', 'profile', 'listing', 'legit', 'legit_review')
    AND r.created_at >= now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Tu as envoyé trop de signalements cette heure.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO myvault.content_reports AS r (reporter_id, reported_id, kind, target_id, reason, excerpt)
    VALUES (actor, reported, legit_report.kind, target, legit_report.reason, left(snippet, 1200))
    ON CONFLICT ON CONSTRAINT content_reports_reporter_id_kind_target_id_key DO NOTHING
    RETURNING r.id, r.created_at INTO report_id, report_created_at;
  IF report_id IS NOT NULL AND kind = 'legit' THEN
    INSERT INTO myvault.post_report_photos (report_id, position, bytes)
      SELECT report_id, m.position, m.bytes FROM myvault.legit_photos m WHERE m.check_id = target;
  END IF;
  RETURN QUERY SELECT reported, left(snippet, 1200), report_created_at, report_id IS NOT NULL;
END
$$;

-- Ménage : contenus masqués d'une demande ou d'un avis retiré ; signalements
-- visant un compte supprimé (avant le SET NULL de la migration 016).
CREATE FUNCTION myvault.remove_legit_content()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF TG_ARGV[0] = 'account' THEN
    DELETE FROM myvault.content_reports r WHERE r.reported_id = OLD.id
      AND r.kind IN ('legit', 'legit_review');
  ELSE
    DELETE FROM myvault.hidden_content h WHERE h.kind = TG_ARGV[0] AND h.target_id = OLD.id;
  END IF;
  RETURN OLD;
END
$$;

CREATE TRIGGER legit_remove_account_content BEFORE DELETE ON myvault.users
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_legit_content('account');
CREATE TRIGGER legit_remove_hidden AFTER DELETE ON myvault.legit_checks
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_legit_content('legit');
CREATE TRIGGER legit_review_remove_hidden AFTER DELETE ON myvault.legit_reviews
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_legit_content('legit_review');

REVOKE ALL ON FUNCTION
  myvault.legit_visible(myvault.legit_checks, text[]),
  myvault.legit_review_visible(myvault.legit_reviews, text[]),
  myvault.legit_json(myvault.legit_checks, text[]),
  myvault.legit_require_visible(uuid, text[]),
  myvault.remove_legit_content()
FROM PUBLIC;

REVOKE ALL ON FUNCTION
  myvault.legit_feed(text, timestamptz, uuid, integer, text[]),
  myvault.legit_detail(uuid, text[]),
  myvault.legit_photo(uuid, integer, text[]),
  myvault.legit_reviews(uuid, text[]),
  myvault.legit_create(text, text, text, integer, bytea[]),
  myvault.legit_vote(uuid, text, text[]),
  myvault.legit_review(uuid, text, text[]),
  myvault.legit_remove(uuid),
  myvault.legit_remove_review(uuid),
  myvault.legit_report(text, uuid, text, text[])
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  myvault.legit_feed(text, timestamptz, uuid, integer, text[]),
  myvault.legit_detail(uuid, text[]),
  myvault.legit_photo(uuid, integer, text[]),
  myvault.legit_reviews(uuid, text[]),
  myvault.legit_create(text, text, text, integer, bytea[]),
  myvault.legit_vote(uuid, text, text[]),
  myvault.legit_review(uuid, text, text[]),
  myvault.legit_remove(uuid),
  myvault.legit_remove_review(uuid),
  myvault.legit_report(text, uuid, text, text[])
TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (29);
COMMIT;
