-- À appliquer avec le propriétaire de la base.
-- Authentification de cartes (docs/COMMUNAUTE.md) : une demande ne choisit
-- plus sa carte dans le catalogue, seulement de vraies photos (recto, verso,
-- gros plan). Les colonnes card_id et card_name deviennent facultatives : les
-- demandes déjà publiées gardent leur carte, les nouvelles n'en ont pas.
-- Mêmes signatures de fonctions : les droits de la migration 029 restent.
-- Aucune donnée existante n'est modifiée.
BEGIN;

ALTER TABLE myvault.legit_checks ALTER COLUMN card_id DROP NOT NULL;
ALTER TABLE myvault.legit_checks ALTER COLUMN card_name DROP NOT NULL;

CREATE OR REPLACE FUNCTION myvault.legit_create(card_id text, card_name text, caption text,
  duration_hours integer, photos bytea[])
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  clean_name text := nullif(btrim(coalesce(card_name, '')), '');
  clean_caption text := btrim(coalesce(caption, ''));
  selected_photos bytea[] := coalesce(photos, '{}'::bytea[]);
  new_check uuid;
BEGIN
  IF (card_id IS NULL) <> (clean_name IS NULL)
    OR length(clean_name) > 120
    OR length(clean_caption) > 500
    OR NOT myvault.post_contact_free(clean_caption)
    OR length(card_id) > 120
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

CREATE OR REPLACE FUNCTION myvault.legit_report(kind text, target uuid, reason text,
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
    SELECT l.author_id, concat_ws(E'\n', '[Authentification]' || coalesce(' ' || l.card_name || ' (' || l.card_id || ')', ''),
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

INSERT INTO myvault.schema_migrations(version) VALUES (32);
COMMIT;
