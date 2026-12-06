-- MyVault V2 — PostgreSQL 16+ — exécuter une seule fois dans une base vide.
-- Aucun utilisateur, mot de passe, ni exemplaire personnel n'est créé ici.
BEGIN;
CREATE SCHEMA myvault;
REVOKE ALL ON SCHEMA myvault FROM PUBLIC;
SET LOCAL search_path = myvault, pg_catalog;

CREATE TABLE schema_migrations (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 70),
  password_hash text NOT NULL CHECK (length(password_hash) >= 20),
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email)
);
CREATE TABLE catalog_sets (
  id text PRIMARY KEY,
  name text NOT NULL,
  series_id text,
  series_name text,
  release_date date,
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object')
);
CREATE TABLE catalog_cards (
  id text PRIMARY KEY,
  set_id text NOT NULL REFERENCES catalog_sets(id) ON DELETE RESTRICT,
  local_number text NOT NULL,
  name text NOT NULL,
  language text NOT NULL DEFAULT 'fr' CHECK (language = 'fr'),
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object')
);
CREATE INDEX catalog_cards_set_idx ON catalog_cards(set_id);
CREATE TABLE catalog_aliases (
  old_id text PRIMARY KEY,
  card_id text NOT NULL REFERENCES catalog_cards(id) ON DELETE RESTRICT,
  CHECK (old_id <> card_id)
);
CREATE TABLE catalog_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id text NOT NULL REFERENCES catalog_cards(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (length(btrim(code)) > 0),
  label text NOT NULL CHECK (length(btrim(label)) > 0),
  evidence text NOT NULL CHECK (length(btrim(evidence)) > 0),
  attributes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(attributes) = 'object'),
  UNIQUE (card_id, code),
  UNIQUE (card_id, id)
);
CREATE TABLE owned_copies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  card_id text NOT NULL REFERENCES catalog_cards(id) ON DELETE RESTRICT,
  variant_id uuid,
  condition text NOT NULL DEFAULT 'unspecified'
    CHECK (condition IN ('unspecified','like_new','very_good','good','played','damaged')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id),
  FOREIGN KEY (card_id, variant_id) REFERENCES catalog_variants(card_id, id) ON DELETE RESTRICT
);
CREATE INDEX owned_copies_owner_card_idx ON owned_copies(owner_id, card_id);
CREATE TABLE binders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 70),
  page_size smallint NOT NULL DEFAULT 9 CHECK (page_size IN (9,12)),
  page_count integer NOT NULL DEFAULT 1 CHECK (page_count > 0),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);
CREATE TABLE binder_slots (
  binder_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  slot_index integer NOT NULL CHECK (slot_index >= 0),
  copy_id uuid,
  reserved_card_id text REFERENCES catalog_cards(id) ON DELETE RESTRICT,
  reserved_variant_id uuid,
  PRIMARY KEY (binder_id, slot_index) DEFERRABLE INITIALLY IMMEDIATE,
  CONSTRAINT one_location_per_copy UNIQUE (copy_id) DEFERRABLE INITIALLY IMMEDIATE,
  FOREIGN KEY (owner_id, binder_id) REFERENCES binders(owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, copy_id) REFERENCES owned_copies(owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (reserved_card_id, reserved_variant_id) REFERENCES catalog_variants(card_id, id) ON DELETE RESTRICT,
  CONSTRAINT slot_content CHECK (
    (copy_id IS NOT NULL AND reserved_card_id IS NULL AND reserved_variant_id IS NULL)
    OR (copy_id IS NULL AND reserved_card_id IS NOT NULL)
  )
);
CREATE INDEX binder_slots_owner_idx ON binder_slots(owner_id);
CREATE TABLE wishlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 70),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);
CREATE TABLE wishlist_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  wishlist_id uuid NOT NULL,
  card_id text NOT NULL REFERENCES catalog_cards(id) ON DELETE RESTRICT,
  variant_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, wishlist_id) REFERENCES wishlists(owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (card_id, variant_id) REFERENCES catalog_variants(card_id, id) ON DELETE RESTRICT,
  UNIQUE NULLS NOT DISTINCT (wishlist_id, card_id, variant_id)
);
CREATE INDEX wishlist_entries_owner_idx ON wishlist_entries(owner_id);
CREATE TABLE mutation_requests (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  operation text NOT NULL CHECK (length(btrim(operation)) BETWEEN 1 AND 80),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, request_id)
);

-- Pas de ligne = case vide. Le rang absolu reste stable lors du changement 9/12.
CREATE FUNCTION check_slot_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE capacity bigint;
BEGIN
  SELECT page_size::bigint * page_count INTO capacity
    FROM myvault.binders WHERE id = NEW.binder_id AND owner_id = NEW.owner_id FOR UPDATE;
  IF capacity IS NULL OR NEW.slot_index >= capacity THEN
    RAISE EXCEPTION 'Emplacement hors du classeur ou classeur inaccessible' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER slot_capacity BEFORE INSERT OR UPDATE ON binder_slots
  FOR EACH ROW EXECUTE FUNCTION check_slot_capacity();
CREATE FUNCTION check_binder_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM myvault.binder_slots
             WHERE binder_id = NEW.id AND slot_index >= NEW.page_size::bigint * NEW.page_count) THEN
    RAISE EXCEPTION 'Les nouvelles pages ne contiennent pas toutes les cases' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER binder_capacity BEFORE UPDATE OF page_size, page_count ON binders
  FOR EACH ROW EXECUTE FUNCTION check_binder_capacity();

-- Protection supplémentaire : le futur serveur fixera l'identité dans une transaction.
-- Aucune connexion directe à la base ne doit être fournie au navigateur.
CREATE FUNCTION current_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('myvault.user_id', true), '')::uuid
$$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['owned_copies','binders','binder_slots','wishlists','wishlist_entries','mutation_requests'] LOOP
    EXECUTE format('ALTER TABLE myvault.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE myvault.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY account_isolation ON myvault.%I USING (owner_id = myvault.current_user_id()) WITH CHECK (owner_id = myvault.current_user_id())', t);
  END LOOP;
END;
$$;
REVOKE ALL ON ALL TABLES IN SCHEMA myvault FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA myvault FROM PUBLIC;
INSERT INTO schema_migrations(version) VALUES (1);
COMMIT;
