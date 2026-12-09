-- À appliquer avec le propriétaire de la base.
-- Connexion avec le pseudo (maquette DexVault, écran « Se connecter » :
-- « E-mail ou pseudo »). Le serveur de comptes ne voit pas les profils des
-- autres (sécurité par ligne) : cette fonction lui rend seulement le compte qui
-- porte ce pseudo, sans rien montrer du profil, pour vérifier le mot de passe.
-- Les mêmes limites de tentatives et le même message d'erreur que pour
-- l'adresse e-mail s'appliquent (server/auth-service.cjs).
-- Aucune donnée existante n'est modifiée.
BEGIN;
CREATE FUNCTION myvault.login_user_by_handle(wanted text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT p.user_id FROM myvault.profiles p
  WHERE p.handle = lower(ltrim(btrim(wanted), '@'))
$$;
REVOKE ALL ON FUNCTION myvault.login_user_by_handle(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.login_user_by_handle(text) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (35);
COMMIT;
