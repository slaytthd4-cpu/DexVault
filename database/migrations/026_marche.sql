-- À appliquer avec le propriétaire de la base.
-- Marché de l'Espace Commu (docs/COMMUNAUTE.md, « Marché ») : annonces de
-- vente des joueurs. Deux sortes d'annonces :
-- - « DexVault » : faite ici, avec une photo du recto et une du verso, la
--   remise (envoi, main propre ou les deux) et « échange possible » ;
-- - « lien » : une annonce eBay, Vinted ou Cardmarket, dont le joueur colle
--   l'adresse ; les photos restent sur ce site.
-- Dans les deux cas : nom de l'annonce, carte du catalogue, prix et état sont
-- obligatoires. Aucun paiement sur DexVault : on contacte le vendeur par la
-- messagerie. Visibilité, blocages, suspensions et liste des comptes d'essai
-- suivent les publications (migration 018). Une annonce vendue ne se voit
-- plus que de son vendeur. Le rôle du site n'accède aux tables que par les
-- fonctions ci-dessous.
BEGIN;

CREATE TABLE myvault.listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('dexvault', 'ebay', 'vinted', 'cardmarket')),
  url text CHECK (url IS NULL OR length(url) <= 500),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 80),
  card_id text NOT NULL CHECK (length(card_id) BETWEEN 1 AND 120),
  card_name text NOT NULL CHECK (length(btrim(card_name)) BETWEEN 1 AND 120),
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 1 AND 10000000),
  condition text NOT NULL CHECK (condition IN ('mint', 'near_mint', 'good', 'played', 'poor')),
  delivery text CHECK (delivery IN ('envoi', 'main', 'deux')),
  trade boolean NOT NULL DEFAULT false,
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  sold_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((source = 'dexvault') = (url IS NULL)),
  CHECK (source = 'dexvault' OR (delivery IS NULL AND NOT trade)),
  CHECK (source <> 'dexvault' OR delivery IS NOT NULL)
);
CREATE INDEX listings_recent_idx ON myvault.listings (created_at DESC, id DESC)
  WHERE sold_at IS NULL;
CREATE INDEX listings_seller_idx ON myvault.listings (seller_id, created_at DESC, id DESC);

CREATE TABLE myvault.listing_photos (
  listing_id uuid NOT NULL REFERENCES myvault.listings(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 2),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 4 AND 450000
    AND substring(bytes FROM 1 FOR 2) = decode('ffd8', 'hex')
    AND substring(bytes FROM octet_length(bytes) - 1 FOR 2) = decode('ffd9', 'hex')),
  PRIMARY KEY (listing_id, position)
);

ALTER TABLE myvault.content_reports DROP CONSTRAINT content_reports_kind_check,
  ADD CONSTRAINT content_reports_kind_check
    CHECK (kind IN ('activity', 'post', 'reply', 'profile', 'listing'));
ALTER TABLE myvault.hidden_content DROP CONSTRAINT hidden_content_kind_check,
  ADD CONSTRAINT hidden_content_kind_check
    CHECK (kind IN ('message', 'activity', 'post', 'reply', 'profile', 'listing'));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['listings', 'listing_photos'] LOOP
    EXECUTE format('ALTER TABLE myvault.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE myvault.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_manage ON myvault.%I TO %I USING (true) WITH CHECK (true)', t, current_user);
    EXECUTE format('REVOKE ALL ON myvault.%I FROM PUBLIC', t);
  END LOOP;
  EXECUTE format('CREATE POLICY listing_report_send ON myvault.content_reports FOR INSERT TO %I WITH CHECK (kind = ''listing'')', current_user);
  EXECUTE format('CREATE POLICY listing_report_remove ON myvault.content_reports FOR DELETE TO %I USING (kind = ''listing'')', current_user);
  EXECUTE format('CREATE POLICY listing_hidden_remove ON myvault.hidden_content FOR DELETE TO %I USING (kind = ''listing'')', current_user);
END
$$;

-- Site d'une adresse d'annonce : eBay, Vinted ou Cardmarket en https, sinon
-- NULL (adresse refusée).
CREATE FUNCTION myvault.market_source(url text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT CASE
    WHEN url IS NULL OR length(url) > 500 OR url ~ '[[:space:][:cntrl:]<>"\\]' THEN NULL
    WHEN url ~* '^https://(www\.|m\.)?ebay\.(fr|com|de|it|es|be|ch|at|nl|ie|ca|co\.uk|com\.au)(/[^[:space:]]*)?$' THEN 'ebay'
    WHEN url ~* '^https://(www\.)?vinted\.(fr|be|es|it|de|nl|pl|pt|lu|at|co\.uk|com|cz|lt|sk|hu|ro|se|fi|dk|gr|hr|ie)(/[^[:space:]]*)?$' THEN 'vinted'
    WHEN url ~* '^https://(www\.)?cardmarket\.com(/[^[:space:]]*)?$' THEN 'cardmarket'
  END
$$;

-- Texte sans majuscules ni accents, pour la recherche.
CREATE FUNCTION myvault.market_fold(value text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT translate(lower(coalesce(value, '')),
    'àáâãäåçèéêëìíîïñòóôõöùúûüýÿœæ', 'aaaaaaceeeeiiiinooooouuuuyyoa')
$$;

CREATE FUNCTION myvault.market_visible(item myvault.listings, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND NOT myvault.post_hidden('listing', item.id)
    AND (item.seller_id = myvault.current_user_id()
      OR (item.sold_at IS NULL
        AND myvault.post_author_visible(item.seller_id, allowed_handles)))
$$;

CREATE FUNCTION myvault.market_json(item myvault.listings)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', item.id, 'source', item.source, 'url', item.url,
    'title', item.title, 'cardId', item.card_id, 'cardName', item.card_name,
    'price', item.price_cents, 'condition', item.condition,
    'delivery', item.delivery, 'trade', item.trade,
    'description', item.description, 'sold', item.sold_at IS NOT NULL,
    'createdAt', item.created_at, 'seller', myvault.post_author(item.seller_id),
    'mine', item.seller_id = myvault.current_user_id(),
    'photoCount', (SELECT count(*) FROM myvault.listing_photos m WHERE m.listing_id = item.id))
$$;

-- Annonces du Marché, de la plus récente à la plus ancienne. scope : 'all',
-- un site ('dexvault', 'ebay', 'vinted', 'cardmarket') ou 'mine' (les
-- miennes, vendues comprises). search : morceau du nom de l'annonce ou de la
-- carte (sans accents).
CREATE FUNCTION myvault.market_feed(scope text, search text, before_at timestamptz,
  before_id uuid, page_size integer, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.market_json(l) FROM myvault.listings l
    WHERE (before_at IS NULL OR (l.created_at, l.id) < (before_at, before_id))
      AND (CASE WHEN scope = 'mine' THEN l.seller_id = myvault.current_user_id()
        ELSE l.sold_at IS NULL AND (scope = 'all' OR l.source = scope) END)
      AND (search IS NULL OR strpos(myvault.market_fold(l.title || ' ' || l.card_name),
        myvault.market_fold(search)) > 0)
      AND myvault.market_visible(l, allowed_handles)
    ORDER BY l.created_at DESC, l.id DESC
    LIMIT least(greatest(page_size, 1), 51)
$$;

-- Mes annonces : combien en vente, combien vendues.
CREATE FUNCTION myvault.market_mine_counts()
RETURNS TABLE (on_sale integer, sold integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT count(*) FILTER (WHERE l.sold_at IS NULL)::integer,
    count(*) FILTER (WHERE l.sold_at IS NOT NULL)::integer
  FROM myvault.listings l
  WHERE l.seller_id = myvault.current_user_id()
    AND NOT myvault.post_hidden('listing', l.id)
$$;

CREATE FUNCTION myvault.market_detail(target uuid, allowed_handles text[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.market_json(l) FROM myvault.listings l
    WHERE l.id = target AND myvault.market_visible(l, allowed_handles)
$$;

CREATE FUNCTION myvault.market_photo(target uuid, wanted_position integer,
  allowed_handles text[] DEFAULT NULL)
RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT m.bytes FROM myvault.listing_photos m
    JOIN myvault.listings l ON l.id = m.listing_id
    WHERE m.listing_id = target AND m.position = wanted_position
      AND myvault.market_visible(l, allowed_handles)
$$;

CREATE FUNCTION myvault.market_create(link text, title text, card_id text, card_name text,
  price_cents integer, condition text, delivery text, trade boolean, description text,
  photos bytea[])
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  site text := CASE WHEN link IS NULL THEN 'dexvault' ELSE myvault.market_source(link) END;
  clean_title text := btrim(coalesce(title, ''));
  clean_name text := btrim(coalesce(card_name, ''));
  clean_description text := btrim(coalesce(description, ''));
  selected_photos bytea[] := coalesce(photos, '{}'::bytea[]);
  new_listing uuid;
BEGIN
  IF site = 'dexvault' AND clean_title = '' THEN
    clean_title := left(clean_name, 80);
  END IF;
  IF site IS NULL
    OR length(clean_title) NOT BETWEEN 1 AND 80
    OR length(clean_name) NOT BETWEEN 1 AND 120
    OR length(clean_description) > 500
    OR NOT myvault.post_contact_free(clean_title)
    OR NOT myvault.post_contact_free(clean_description)
    OR card_id IS NULL OR length(card_id) > 120
    OR card_id !~ '^[A-Za-z0-9]([A-Za-z0-9._!-]|%3F)*$' OR position('..' IN card_id) > 0
    OR price_cents IS NULL OR price_cents NOT BETWEEN 1 AND 10000000
    OR condition IS NULL OR condition NOT IN ('mint', 'near_mint', 'good', 'played', 'poor')
    OR trade IS NULL
    OR (array_ndims(selected_photos) IS NOT NULL AND array_ndims(selected_photos) <> 1)
    OR EXISTS (SELECT 1 FROM unnest(selected_photos) AS bytes
      WHERE bytes IS NULL OR octet_length(bytes) NOT BETWEEN 4 AND 450000
        OR substring(bytes FROM 1 FOR 2) <> decode('ffd8', 'hex')
        OR substring(bytes FROM octet_length(bytes) - 1 FOR 2) <> decode('ffd9', 'hex'))
    OR (site = 'dexvault' AND (cardinality(selected_photos) <> 2
      OR delivery IS NULL OR delivery NOT IN ('envoi', 'main', 'deux')))
    OR (site <> 'dexvault' AND (cardinality(selected_photos) <> 0
      OR delivery IS NOT NULL OR trade)) THEN
    RAISE EXCEPTION 'Annonce non valide.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 26));
  IF (SELECT count(*) FROM myvault.listings l
    WHERE l.seller_id = actor AND l.created_at >= now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Tu as publié trop d’annonces cette heure.' USING ERRCODE = '54000';
  END IF;
  IF (SELECT count(*) FROM myvault.listings l
    WHERE l.seller_id = actor AND l.sold_at IS NULL) >= 60 THEN
    RAISE EXCEPTION 'Tu as déjà 60 annonces en vente.' USING ERRCODE = '54001';
  END IF;

  INSERT INTO myvault.listings (seller_id, source, url, title, card_id, card_name,
    price_cents, condition, delivery, trade, description)
  VALUES (actor, site, link, clean_title, card_id, clean_name, price_cents, condition,
    CASE WHEN site = 'dexvault' THEN delivery END, site = 'dexvault' AND trade,
    clean_description)
  RETURNING id INTO new_listing;
  INSERT INTO myvault.listing_photos (listing_id, position, bytes)
    SELECT new_listing, p.position, p.bytes
    FROM unnest(selected_photos) WITH ORDINALITY AS p(bytes, position);
  RETURN new_listing;
END
$$;

-- Le vendeur change le prix, marque vendue / remet en vente, ou retire son
-- annonce. Renvoie false si l'annonce n'est pas (ou plus) la sienne.
CREATE FUNCTION myvault.market_set_price(target uuid, price_cents integer)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE actor uuid := myvault.post_require_actor();
BEGIN
  IF price_cents IS NULL OR price_cents NOT BETWEEN 1 AND 10000000 THEN
    RAISE EXCEPTION 'Prix non valide.' USING ERRCODE = '22023';
  END IF;
  UPDATE myvault.listings l SET price_cents = market_set_price.price_cents
    WHERE l.id = target AND l.seller_id = actor;
  RETURN FOUND;
END
$$;

CREATE FUNCTION myvault.market_set_sold(target uuid, sold boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE actor uuid := myvault.post_require_actor();
BEGIN
  IF sold IS NULL THEN
    RAISE EXCEPTION 'Action non valide.' USING ERRCODE = '22023';
  END IF;
  IF NOT sold AND EXISTS (SELECT 1 FROM myvault.listings l
      WHERE l.id = target AND l.seller_id = actor AND l.sold_at IS NOT NULL)
    AND (SELECT count(*) FROM myvault.listings l
      WHERE l.seller_id = actor AND l.sold_at IS NULL) >= 60 THEN
    RAISE EXCEPTION 'Tu as déjà 60 annonces en vente.' USING ERRCODE = '54001';
  END IF;
  UPDATE myvault.listings l
    SET sold_at = CASE WHEN sold THEN coalesce(l.sold_at, now()) END
    WHERE l.id = target AND l.seller_id = actor;
  RETURN FOUND;
END
$$;

CREATE FUNCTION myvault.market_remove(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  DELETE FROM myvault.listings l WHERE l.id = target AND l.seller_id = myvault.current_user_id();
  RETURN FOUND;
END
$$;

-- Signaler une annonce : même règles que new_content_report (migration 018),
-- photos copiées pour les modérateurs (post_report_photos).
CREATE FUNCTION myvault.market_report(target uuid, reason text, allowed_handles text[] DEFAULT NULL)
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
  SELECT l.seller_id, concat_ws(E'\n', l.title, l.card_name || ' (' || l.card_id || ')',
    to_char(l.price_cents / 100.0, 'FM999999990.00') || ' €',
    nullif(l.description, ''), l.url,
    CASE WHEN EXISTS (SELECT 1 FROM myvault.listing_photos m WHERE m.listing_id = l.id)
      THEN 'Photo(s) jointe(s)' END)
  INTO reported, snippet FROM myvault.listings l
    WHERE l.id = target AND myvault.market_visible(l, allowed_handles);
  IF reported IS NULL THEN
    RAISE EXCEPTION 'Contenu indisponible.' USING ERRCODE = 'P0002';
  END IF;
  IF reported = actor THEN
    RAISE EXCEPTION 'Tu ne peux pas signaler ton propre contenu.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 18));
  IF EXISTS (SELECT 1 FROM myvault.content_reports r WHERE r.reporter_id = actor
    AND r.kind = 'listing' AND r.target_id = target) THEN
    RETURN QUERY SELECT reported, left(snippet, 1200), NULL::timestamptz, false;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM myvault.content_reports r WHERE r.reporter_id = actor
    AND r.kind IN ('post', 'reply', 'profile', 'listing')
    AND r.created_at >= now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Tu as envoyé trop de signalements cette heure.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO myvault.content_reports AS r (reporter_id, reported_id, kind, target_id, reason, excerpt)
    VALUES (actor, reported, 'listing', target, market_report.reason, left(snippet, 1200))
    ON CONFLICT ON CONSTRAINT content_reports_reporter_id_kind_target_id_key DO NOTHING
    RETURNING r.id, r.created_at INTO report_id, report_created_at;
  IF report_id IS NOT NULL THEN
    INSERT INTO myvault.post_report_photos (report_id, position, bytes)
      SELECT report_id, m.position, m.bytes FROM myvault.listing_photos m WHERE m.listing_id = target;
  END IF;
  RETURN QUERY SELECT reported, left(snippet, 1200), report_created_at, report_id IS NOT NULL;
END
$$;

-- Ménage : contenus masqués d'une annonce retirée ; signalements d'annonces
-- d'un compte supprimé (avant le SET NULL de la migration 016).
CREATE FUNCTION myvault.remove_listing_content()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF TG_ARGV[0] = 'account' THEN
    DELETE FROM myvault.content_reports r WHERE r.reported_id = OLD.id AND r.kind = 'listing';
  ELSE
    DELETE FROM myvault.hidden_content h WHERE h.kind = 'listing' AND h.target_id = OLD.id;
  END IF;
  RETURN OLD;
END
$$;

CREATE TRIGGER listing_remove_account_content BEFORE DELETE ON myvault.users
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_listing_content('account');
CREATE TRIGGER listing_remove_hidden AFTER DELETE ON myvault.listings
  FOR EACH ROW EXECUTE FUNCTION myvault.remove_listing_content('listing');

REVOKE ALL ON FUNCTION
  myvault.market_source(text),
  myvault.market_fold(text),
  myvault.market_visible(myvault.listings, text[]),
  myvault.market_json(myvault.listings),
  myvault.remove_listing_content()
FROM PUBLIC;

REVOKE ALL ON FUNCTION
  myvault.market_feed(text, text, timestamptz, uuid, integer, text[]),
  myvault.market_mine_counts(),
  myvault.market_detail(uuid, text[]),
  myvault.market_photo(uuid, integer, text[]),
  myvault.market_create(text, text, text, text, integer, text, text, boolean, text, bytea[]),
  myvault.market_set_price(uuid, integer),
  myvault.market_set_sold(uuid, boolean),
  myvault.market_remove(uuid),
  myvault.market_report(uuid, text, text[])
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  myvault.market_feed(text, text, timestamptz, uuid, integer, text[]),
  myvault.market_mine_counts(),
  myvault.market_detail(uuid, text[]),
  myvault.market_photo(uuid, integer, text[]),
  myvault.market_create(text, text, text, text, integer, text, text, boolean, text, bytea[]),
  myvault.market_set_price(uuid, integer),
  myvault.market_set_sold(uuid, boolean),
  myvault.market_remove(uuid),
  myvault.market_report(uuid, text, text[])
TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (26);
COMMIT;
