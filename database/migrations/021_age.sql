-- À appliquer avec le propriétaire de la base.
-- Âge à l'inscription (décision du 6 décembre 2026) : 13 ans minimum, et
-- l'accord d'un parent avant 15 ans. On garde la date de naissance (pour savoir
-- quand l'accord n'est plus nécessaire), l'adresse du parent et la date de son
-- accord. Les comptes créés avant n'ont pas de date : rien ne change pour eux.
BEGIN;
ALTER TABLE myvault.users
  ADD COLUMN birth_date date
    CHECK (birth_date BETWEEN DATE '1900-01-01' AND DATE '2100-01-01'),
  ADD COLUMN parent_email text
    CHECK (parent_email = lower(btrim(parent_email)) AND position('@' IN parent_email) > 1),
  ADD COLUMN parent_consent_at timestamptz;
ALTER TABLE myvault_auth.tokens DROP CONSTRAINT tokens_purpose_check;
ALTER TABLE myvault_auth.tokens ADD CONSTRAINT tokens_purpose_check
  CHECK (purpose IN ('verify', 'reset', 'parent'));
GRANT SELECT (birth_date, parent_email, parent_consent_at),
  INSERT (birth_date, parent_email), UPDATE (parent_consent_at)
  ON myvault.users TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (21);
COMMIT;
