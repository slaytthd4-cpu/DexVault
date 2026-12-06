-- Appliquer après la création de l'utilisateur PostgreSQL myvault_authapp.
-- Cet accès est réservé au serveur de comptes et n'a aucun droit sur les collections.
BEGIN;
GRANT CONNECT ON DATABASE myvault_v2 TO myvault_authapp;
GRANT USAGE ON SCHEMA myvault, myvault_auth TO myvault_authapp;
GRANT SELECT (id,email,display_name,password_hash,email_verified_at,created_at),
  INSERT (email,display_name,password_hash), UPDATE (password_hash,email_verified_at)
  ON myvault.users TO myvault_authapp;
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA myvault_auth TO myvault_authapp;
COMMIT;
