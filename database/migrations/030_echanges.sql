-- À appliquer avec le propriétaire de la base.
-- Échanges de l'Espace Commu et avis après un échange (docs/COMMUNAUTE.md,
-- « Échanges et avis ») :
-- - trade_offers : propositions publiques publiées depuis Publier → Échange
--   (« Je propose » / « Je cherche », 1 à 3 cartes de chaque côté, un texte
--   facultatif). Elles s'affichent dans Fil → Échanges ; « Retirer » les
--   supprime ;
-- - trades : proposition d'échange directe d'un joueur à un autre (depuis une
--   proposition publique, un profil ou une conversation). Elle part dans la
--   conversation des deux joueurs (message_id : le message qui la porte, écrit
--   avec les règles de la messagerie). Le destinataire accepte ou refuse,
--   l'auteur peut annuler tant qu'il n'y a pas de réponse ; une fois acceptée,
--   l'un ou l'autre la clôture quand les cartes sont arrivées ;
-- - trade_reviews : après un échange clôturé, chacun peut laisser une note de
--   1 à 5 étoiles et un avis court sur l'autre. Les avis se lisent dans
--   l'onglet Avis du profil, ouvert à tous ceux qui voient le joueur.
-- Aucun paiement sur DexVault. Visibilité, blocages, suspensions et liste des
-- comptes d'essai suivent les publications (migration 018). Le rôle du site
-- n'accède aux tables que par les fonctions ci-dessous. Tout disparaît avec le
-- compte.
BEGIN;

CREATE TABLE myvault.trade_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  give_ids text[] NOT NULL CHECK (cardinality(give_ids) BETWEEN 1 AND 3),
  want_ids text[] NOT NULL CHECK (cardinality(want_ids) BETWEEN 1 AND 3),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trade_offers_recent_idx ON myvault.trade_offers (created_at DESC, id DESC);
CREATE INDEX trade_offers_author_idx ON myvault.trade_offers (author_id, created_at DESC);

-- give_ids : cartes que donne l'auteur (proposer_id) ; want_ids : cartes
-- qu'il demande au destinataire.
CREATE TABLE myvault.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposer_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  receiver_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  offer_id uuid REFERENCES myvault.trade_offers(id) ON DELETE SET NULL,
  message_id uuid REFERENCES myvault.messages(id) ON DELETE SET NULL,
  give_ids text[] NOT NULL CHECK (cardinality(give_ids) BETWEEN 1 AND 3),
  want_ids text[] NOT NULL CHECK (cardinality(want_ids) BETWEEN 1 AND 3),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'refused', 'cancelled', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK (proposer_id <> receiver_id),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL))
);
CREATE INDEX trades_proposer_idx ON myvault.trades (proposer_id, updated_at DESC);
CREATE INDEX trades_receiver_idx ON myvault.trades (receiver_id, updated_at DESC);
CREATE INDEX trades_message_idx ON myvault.trades (message_id);

CREATE TABLE myvault.trade_reviews (
  trade_id uuid NOT NULL REFERENCES myvault.trades(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trade_id, author_id),
  CHECK (author_id <> target_id)
);
CREATE INDEX trade_reviews_target_idx ON myvault.trade_reviews (target_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['trade_offers', 'trades', 'trade_reviews'] LOOP
    EXECUTE format('ALTER TABLE myvault.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE myvault.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_manage ON myvault.%I TO %I USING (true) WITH CHECK (true)', t, current_user);
    EXECUTE format('REVOKE ALL ON myvault.%I FROM PUBLIC', t);
  END LOOP;
END
$$;

-- Identifiants de cartes du catalogue : 1 à 3, bien formés, sans doublon.
CREATE FUNCTION myvault.trade_cards_ok(ids text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT ids IS NOT NULL AND array_ndims(ids) = 1
    AND cardinality(ids) BETWEEN 1 AND 3
    AND cardinality(ids) = (SELECT count(DISTINCT x) FROM unnest(ids) AS x)
    AND NOT EXISTS (SELECT 1 FROM unnest(ids) AS x
      WHERE x IS NULL OR length(x) > 120
        OR x !~ '^[A-Za-z0-9]([A-Za-z0-9._!-]|%3F)*$' OR position('..' IN x) > 0)
$$;

-- Cartes des listes de souhaits du compte connecté (« Pour toi »).
CREATE FUNCTION myvault.trade_my_wishes()
RETURNS text[]
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT coalesce(array_agg(DISTINCT e->>'cardId'), '{}'::text[])
  FROM myvault.collection_snapshots s
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.content->'wishes') = 'array'
    THEN s.content->'wishes' ELSE '[]'::jsonb END) l
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l->'entries') = 'array'
    THEN l->'entries' ELSE '[]'::jsonb END) e
  WHERE s.owner_id = myvault.current_user_id() AND jsonb_typeof(e->'cardId') = 'string'
$$;

CREATE FUNCTION myvault.trade_offer_visible(item myvault.trade_offers, allowed_handles text[])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND (item.author_id = myvault.current_user_id()
      OR myvault.post_author_visible(item.author_id, allowed_handles))
$$;

CREATE FUNCTION myvault.trade_offer_json(item myvault.trade_offers, wishes text[])
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', item.id, 'body', item.body,
    'give', to_jsonb(item.give_ids), 'want', to_jsonb(item.want_ids),
    'createdAt', item.created_at, 'author', myvault.post_author(item.author_id),
    'mine', item.author_id = myvault.current_user_id(),
    'match', item.author_id <> myvault.current_user_id() AND item.give_ids && wishes)
$$;

-- Propositions publiques, de la plus récente à la plus ancienne. scope :
-- 'all', 'match' (elles proposent une carte de mes souhaits), 'mine' ou
-- 'player' (celles d'un joueur : onglet Échanges de son profil).
CREATE FUNCTION myvault.trade_offer_feed(scope text, player uuid, before_at timestamptz,
  before_id uuid, page_size integer, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  WITH me AS (SELECT myvault.trade_my_wishes() AS wishes)
  SELECT myvault.trade_offer_json(o, me.wishes) FROM me, myvault.trade_offers o
    WHERE (before_at IS NULL OR (o.created_at, o.id) < (before_at, before_id))
      AND CASE scope
        WHEN 'mine' THEN o.author_id = myvault.current_user_id()
        WHEN 'player' THEN o.author_id = player
        WHEN 'match' THEN o.author_id <> myvault.current_user_id() AND o.give_ids && me.wishes
        ELSE true END
      AND myvault.trade_offer_visible(o, allowed_handles)
    ORDER BY o.created_at DESC, o.id DESC
    LIMIT least(greatest(page_size, 1), 51)
$$;

CREATE FUNCTION myvault.trade_offer_create(body text, give_ids text[], want_ids text[])
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  clean_body text := btrim(coalesce(body, ''));
  new_offer uuid;
BEGIN
  IF length(clean_body) > 500 OR NOT myvault.post_contact_free(clean_body)
    OR NOT myvault.trade_cards_ok(give_ids) OR NOT myvault.trade_cards_ok(want_ids) THEN
    RAISE EXCEPTION 'Proposition non valide.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 30));
  IF (SELECT count(*) FROM myvault.trade_offers o
    WHERE o.author_id = actor AND o.created_at >= now() - interval '1 hour') >= 10 THEN
    RAISE EXCEPTION 'Tu as publié trop de propositions cette heure.' USING ERRCODE = '54000';
  END IF;
  IF (SELECT count(*) FROM myvault.trade_offers o WHERE o.author_id = actor) >= 20 THEN
    RAISE EXCEPTION 'Tu as déjà 20 propositions en ligne.' USING ERRCODE = '54001';
  END IF;
  INSERT INTO myvault.trade_offers (author_id, body, give_ids, want_ids)
    VALUES (actor, clean_body, give_ids, want_ids)
    RETURNING id INTO new_offer;
  RETURN new_offer;
END
$$;

CREATE FUNCTION myvault.trade_offer_remove(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  DELETE FROM myvault.trade_offers o
    WHERE o.id = target AND o.author_id = myvault.current_user_id();
  RETURN FOUND;
END
$$;

-- Peut-on proposer un échange à ce joueur (visible, pas bloqué, pas suspendu,
-- compte d'essai pendant le développement) ? La messagerie décide ensuite si
-- le message peut partir.
CREATE FUNCTION myvault.trade_can_propose(target uuid, allowed_handles text[] DEFAULT NULL)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.current_user_id() IS NOT NULL
    AND target IS NOT NULL AND target <> myvault.current_user_id()
    AND NOT myvault.is_suspended(myvault.current_user_id())
    AND myvault.post_actor_visible(target, allowed_handles)
$$;

-- Enregistre une proposition directe, après le message qui la porte (écrit
-- juste avant par le compte connecté, dans sa conversation avec `receiver`).
CREATE FUNCTION myvault.trade_create(receiver uuid, give_ids text[], want_ids text[],
  offer uuid, message uuid, allowed_handles text[] DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  new_trade uuid;
BEGIN
  IF NOT myvault.trade_cards_ok(give_ids) OR NOT myvault.trade_cards_ok(want_ids) THEN
    RAISE EXCEPTION 'Proposition non valide.' USING ERRCODE = '22023';
  END IF;
  IF NOT myvault.trade_can_propose(receiver, allowed_handles)
    OR NOT EXISTS (SELECT 1 FROM myvault.messages m
      JOIN myvault.conversations c ON c.id = m.conversation_id
      WHERE m.id = message AND m.sender_id = actor
        AND receiver IN (c.user_a, c.user_b) AND actor IN (c.user_a, c.user_b))
    OR (offer IS NOT NULL AND NOT EXISTS (SELECT 1 FROM myvault.trade_offers o
      WHERE o.id = offer AND o.author_id = receiver)) THEN
    RAISE EXCEPTION 'Joueur indisponible.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text, 30));
  IF (SELECT count(*) FROM myvault.trades t
    WHERE t.proposer_id = actor AND t.created_at >= now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'Tu as proposé trop d’échanges cette heure.' USING ERRCODE = '54000';
  END IF;
  IF (SELECT count(*) FROM myvault.trades t
    WHERE t.proposer_id = actor AND t.status = 'pending') >= 30 THEN
    RAISE EXCEPTION 'Tu as déjà 30 propositions sans réponse.' USING ERRCODE = '54001';
  END IF;
  INSERT INTO myvault.trades (proposer_id, receiver_id, offer_id, message_id, give_ids, want_ids)
    VALUES (actor, receiver, offer, message, give_ids, want_ids)
    RETURNING id INTO new_trade;
  RETURN new_trade;
END
$$;

-- Un échange vu par le compte connecté : « give » = ce que l'auteur donne.
CREATE FUNCTION myvault.trade_json(item myvault.trades)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('id', item.id, 'status', item.status,
    'give', to_jsonb(item.give_ids), 'want', to_jsonb(item.want_ids),
    'iProposed', item.proposer_id = myvault.current_user_id(),
    'other', myvault.post_author(CASE WHEN item.proposer_id = myvault.current_user_id()
      THEN item.receiver_id ELSE item.proposer_id END),
    'messageId', item.message_id, 'offerId', item.offer_id,
    'createdAt', item.created_at, 'updatedAt', item.updated_at,
    'closedAt', item.closed_at,
    'myStars', (SELECT r.stars FROM myvault.trade_reviews r
      WHERE r.trade_id = item.id AND r.author_id = myvault.current_user_id()))
$$;

-- Mes échanges (les plus récents d'abord), ou seulement ceux avec `other`
-- (dans une conversation). Sans ceux avec un joueur bloqué.
CREATE FUNCTION myvault.my_trades(other uuid, before_at timestamptz, before_id uuid,
  page_size integer)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT myvault.trade_json(t) FROM myvault.trades t
    WHERE myvault.current_user_id() IN (t.proposer_id, t.receiver_id)
      AND (other IS NULL OR other IN (t.proposer_id, t.receiver_id))
      AND NOT myvault.blocked_with(CASE WHEN t.proposer_id = myvault.current_user_id()
        THEN t.receiver_id ELSE t.proposer_id END)
      AND (before_at IS NULL OR (t.updated_at, t.id) < (before_at, before_id))
    ORDER BY t.updated_at DESC, t.id DESC
    LIMIT least(greatest(page_size, 1), 51)
$$;

-- Répondre à une proposition : 'accept' et 'refuse' pour le destinataire
-- (en attente), 'cancel' pour l'auteur (en attente), 'close' pour l'un ou
-- l'autre une fois acceptée. Renvoie l'échange, ou NULL si l'action n'est
-- pas (ou plus) possible.
CREATE FUNCTION myvault.trade_answer(target uuid, action text)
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

-- Avis après un échange clôturé : une fois par échange et par joueur.
CREATE FUNCTION myvault.trade_review(target uuid, stars integer, body text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.post_require_actor();
  clean_body text := btrim(coalesce(body, ''));
  other uuid;
BEGIN
  IF stars IS NULL OR stars NOT BETWEEN 1 AND 5 OR length(clean_body) > 300
    OR NOT myvault.post_contact_free(clean_body) THEN
    RAISE EXCEPTION 'Avis non valide.' USING ERRCODE = '22023';
  END IF;
  SELECT CASE WHEN t.proposer_id = actor THEN t.receiver_id ELSE t.proposer_id END
    INTO other FROM myvault.trades t
    WHERE t.id = target AND t.status = 'closed' AND actor IN (t.proposer_id, t.receiver_id);
  IF other IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO myvault.trade_reviews (trade_id, author_id, target_id, stars, body)
    VALUES (target, actor, other, stars, clean_body)
    ON CONFLICT (trade_id, author_id) DO NOTHING;
  RETURN FOUND;
END
$$;

-- Note d'un joueur : moyenne, nombre d'avis et répartition 5 → 1. Ouverte à
-- tous ceux qui voient le joueur, même si le reste de son profil est privé.
CREATE FUNCTION myvault.trade_rating(target uuid, allowed_handles text[] DEFAULT NULL)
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
    AND (target = myvault.current_user_id()
      OR myvault.post_actor_visible(target, allowed_handles))
$$;

-- Avis reçus par un joueur, les plus récents d'abord (auteurs visibles).
CREATE FUNCTION myvault.trade_reviews_of(target uuid, before_at timestamptz,
  before_author uuid, page_size integer, allowed_handles text[] DEFAULT NULL)
RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT jsonb_build_object('tradeId', r.trade_id, 'stars', r.stars, 'body', r.body,
    'createdAt', r.created_at, 'author', myvault.post_author(r.author_id),
    'give', to_jsonb(CASE WHEN t.proposer_id = r.author_id THEN t.give_ids ELSE t.want_ids END),
    'want', to_jsonb(CASE WHEN t.proposer_id = r.author_id THEN t.want_ids ELSE t.give_ids END))
  FROM myvault.trade_reviews r
  JOIN myvault.trades t ON t.id = r.trade_id
  WHERE r.target_id = target
    AND (target = myvault.current_user_id()
      OR myvault.post_actor_visible(target, allowed_handles))
    AND (r.author_id = myvault.current_user_id()
      OR myvault.post_actor_visible(r.author_id, allowed_handles))
    AND (before_at IS NULL OR (r.created_at, r.author_id) < (before_at, before_author))
  ORDER BY r.created_at DESC, r.author_id DESC
  LIMIT least(greatest(page_size, 1), 51)
$$;

REVOKE ALL ON FUNCTION
  myvault.trade_cards_ok(text[]),
  myvault.trade_my_wishes(),
  myvault.trade_offer_visible(myvault.trade_offers, text[]),
  myvault.trade_offer_json(myvault.trade_offers, text[]),
  myvault.trade_json(myvault.trades)
FROM PUBLIC;

REVOKE ALL ON FUNCTION
  myvault.trade_offer_feed(text, uuid, timestamptz, uuid, integer, text[]),
  myvault.trade_offer_create(text, text[], text[]),
  myvault.trade_offer_remove(uuid),
  myvault.trade_can_propose(uuid, text[]),
  myvault.trade_create(uuid, text[], text[], uuid, uuid, text[]),
  myvault.my_trades(uuid, timestamptz, uuid, integer),
  myvault.trade_answer(uuid, text),
  myvault.trade_review(uuid, integer, text),
  myvault.trade_rating(uuid, text[]),
  myvault.trade_reviews_of(uuid, timestamptz, uuid, integer, text[])
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  myvault.trade_offer_feed(text, uuid, timestamptz, uuid, integer, text[]),
  myvault.trade_offer_create(text, text[], text[]),
  myvault.trade_offer_remove(uuid),
  myvault.trade_can_propose(uuid, text[]),
  myvault.trade_create(uuid, text[], text[], uuid, uuid, text[]),
  myvault.my_trades(uuid, timestamptz, uuid, integer),
  myvault.trade_answer(uuid, text),
  myvault.trade_review(uuid, integer, text),
  myvault.trade_rating(uuid, text[]),
  myvault.trade_reviews_of(uuid, timestamptz, uuid, integer, text[])
TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (30);
COMMIT;
