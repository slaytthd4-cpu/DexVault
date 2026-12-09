-- À appliquer avec le propriétaire de la base.
-- Photo de profil importée de la galerie (docs/COMMUNAUTE.md, « Modifier mon
-- profil ») : une seule photo par compte, en plus des avatars tirés des cartes.
-- - avatar_photos : la photo (JPEG redessiné par le navigateur, infos cachées
--   effacées par le serveur, 450 Ko au plus) et un jeton aléatoire.
-- - profiles.avatar_card_id vaut « photo-<jeton> » quand la photo sert
--   d'avatar : toutes les listes qui donnent déjà l'avatar la transportent.
--   Un déclencheur refuse le jeton d'une photo qui n'est pas la sienne et
--   efface la photo dès qu'on choisit un autre avatar.
-- - La photo n'est lue que par avatar_photo_bytes : avatar en cours, compte
--   non suspendu, lecteur connecté (ou profil « Tout le monde »).
-- - Modération : masquer un profil signalé retire sa photo
--   (avatar_photo_remove, réservée aux modérateurs).
-- Aucune donnée existante n'est modifiée. Tout part avec le compte.
BEGIN;

CREATE TABLE myvault.avatar_photos (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE CHECK (token ~ '^[0-9a-f]{32}$'),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 4 AND 450000
    AND substring(bytes FROM 1 FOR 2) = decode('ffd8', 'hex')
    AND substring(bytes FROM octet_length(bytes) - 1 FOR 2) = decode('ffd9', 'hex')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE myvault.avatar_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.avatar_photos FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('CREATE POLICY owner_manage ON myvault.avatar_photos TO %I USING (true) WITH CHECK (true)', current_user);
  -- Un modérateur retire la photo d'un autre compte (avatar_photo_remove).
  EXECUTE format('CREATE POLICY avatar_moderation ON myvault.profiles FOR UPDATE TO %I USING (avatar_card_id LIKE ''photo-%%'' AND myvault.is_moderator()) WITH CHECK (avatar_card_id IS NULL)', current_user);
END
$$;
REVOKE ALL ON myvault.avatar_photos FROM PUBLIC;

-- Enregistre (ou remplace) la photo du compte connecté ; rend l'avatar
-- « photo-<jeton> » à mettre dans le profil.
CREATE FUNCTION myvault.avatar_photo_set(photo bytea)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
DECLARE
  actor uuid := myvault.current_user_id();
  new_token text := replace(gen_random_uuid()::text, '-', '');
BEGIN
  IF actor IS NULL OR myvault.is_suspended(actor) THEN
    RAISE EXCEPTION 'Compte inactif' USING ERRCODE = '42501';
  END IF;
  INSERT INTO myvault.avatar_photos (user_id, token, bytes)
  VALUES (actor, new_token, photo)
  ON CONFLICT (user_id) DO UPDATE
    SET token = EXCLUDED.token, bytes = EXCLUDED.bytes, created_at = now();
  RETURN 'photo-' || new_token;
END
$$;

-- Les octets d'une photo de profil, si elle sert encore d'avatar.
CREATE FUNCTION myvault.avatar_photo_bytes(photo_token text)
RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT a.bytes FROM myvault.avatar_photos a
    JOIN myvault.profiles p ON p.user_id = a.user_id
  WHERE a.token = photo_token
    AND p.avatar_card_id = 'photo-' || a.token
    AND (NOT myvault.is_suspended(a.user_id) OR a.user_id = myvault.current_user_id())
    AND (myvault.current_user_id() IS NOT NULL OR p.profile_visibility = 'public')
$$;

-- Modération : retire la photo de profil d'un compte signalé.
CREATE FUNCTION myvault.avatar_photo_remove(target uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF NOT myvault.is_moderator() THEN
    RAISE EXCEPTION 'Réservé aux modérateurs.' USING ERRCODE = '42501';
  END IF;
  UPDATE myvault.profiles SET avatar_card_id = NULL
    WHERE user_id = target AND avatar_card_id LIKE 'photo-%';
  DELETE FROM myvault.avatar_photos WHERE user_id = target;
  RETURN true;
END
$$;

-- Avatar « photo-… » : seulement le jeton de sa propre photo.
CREATE FUNCTION myvault.profile_avatar_check()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF NEW.avatar_card_id LIKE 'photo-%' AND NOT EXISTS (
    SELECT 1 FROM myvault.avatar_photos a
    WHERE a.user_id = NEW.user_id AND 'photo-' || a.token = NEW.avatar_card_id) THEN
    RAISE EXCEPTION 'Avatar non valide.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER profile_avatar_check
  BEFORE INSERT OR UPDATE OF avatar_card_id ON myvault.profiles
  FOR EACH ROW EXECUTE FUNCTION myvault.profile_avatar_check();

-- Un autre avatar choisi : l'ancienne photo est effacée.
CREATE FUNCTION myvault.profile_avatar_cleanup()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF OLD.avatar_card_id LIKE 'photo-%'
    AND NEW.avatar_card_id IS DISTINCT FROM OLD.avatar_card_id THEN
    DELETE FROM myvault.avatar_photos a
      WHERE a.user_id = OLD.user_id AND 'photo-' || a.token = OLD.avatar_card_id;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER profile_avatar_cleanup
  AFTER UPDATE OF avatar_card_id ON myvault.profiles
  FOR EACH ROW EXECUTE FUNCTION myvault.profile_avatar_cleanup();

REVOKE ALL ON FUNCTION myvault.avatar_photo_set(bytea), myvault.avatar_photo_bytes(text),
  myvault.avatar_photo_remove(uuid), myvault.profile_avatar_check(),
  myvault.profile_avatar_cleanup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.avatar_photo_set(bytea), myvault.avatar_photo_bytes(text),
  myvault.avatar_photo_remove(uuid) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (34);
COMMIT;
