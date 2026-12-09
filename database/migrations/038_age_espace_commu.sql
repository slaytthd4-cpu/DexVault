-- À appliquer avec le propriétaire de la base.
-- Âge des comptes créés avant la migration 021 (audit du 9 décembre 2026,
-- décision d'Evan) : ils n'ont pas de date de naissance. À leur première
-- entrée dans l'Espace Commu, on la leur demande, avec les règles de
-- l'inscription : moins de 13 ans, l'Espace Commu reste fermé ; 13 ou 14 ans,
-- il s'ouvre après l'accord d'un parent. La collection reste ouverte à tous.
-- - users.age_asked_at : date donnée à l'entrée de l'Espace Commu (et non à
--   l'inscription). Pour ces comptes, l'attente de l'accord du parent ne ferme
--   que l'Espace Commu, pas la collection (server/auth-service.cjs).
-- - Une date de naissance déjà donnée ne peut plus changer.
-- Les profils de ces comptes sont cachés dans l'Espace Commu par la 039.
-- Aucune donnée existante n'est modifiée.
BEGIN;

ALTER TABLE myvault.users ADD COLUMN age_asked_at timestamptz;

CREATE FUNCTION myvault.users_birth_date_locked()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = myvault, pg_catalog
AS $$
BEGIN
  IF OLD.birth_date IS NOT NULL AND NEW.birth_date IS DISTINCT FROM OLD.birth_date THEN
    RAISE EXCEPTION 'Date de naissance déjà donnée.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION myvault.users_birth_date_locked() FROM PUBLIC;

CREATE TRIGGER users_birth_date_locked BEFORE UPDATE OF birth_date ON myvault.users
  FOR EACH ROW EXECUTE FUNCTION myvault.users_birth_date_locked();

GRANT SELECT (age_asked_at), UPDATE (birth_date, parent_email, age_asked_at)
  ON myvault.users TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (38);
COMMIT;
