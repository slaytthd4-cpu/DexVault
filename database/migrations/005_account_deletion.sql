-- À appliquer avec le propriétaire de myvault_v2.
-- Suppression de compte (droit à l'effacement) : le serveur du site peut effacer
-- la collection puis le compte de la personne connectée, après vérification de
-- son mot de passe. Les sessions et liens e-mail du compte partent avec lui
-- (ON DELETE CASCADE). La sécurité par ligne limite toujours l'effacement des
-- collections au compte fixé par le serveur.
BEGIN;
GRANT DELETE ON myvault.users TO myvault_authapp;
GRANT DELETE ON myvault.collection_snapshots TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (5);
COMMIT;
