-- À appliquer avec le propriétaire de myvault_v2 (compte utilisé par la sauvegarde
-- de nuit, secrets MYVAULT_BACKUP_PGUSER / MYVAULT_BACKUP_PGPASSWORD).
-- Les tables personnelles ont une sécurité par ligne forcée, qui s'applique aussi
-- au propriétaire : pg_dump ne peut donc pas les copier. Cette règle autorise le
-- propriétaire, et lui seul, à LIRE toutes les lignes. Aucune écriture n'est
-- ouverte et le rôle du site (myvault_authapp) reste limité à son compte.
BEGIN;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['owned_copies','binders','binder_slots','wishlists','wishlist_entries','mutation_requests','collection_snapshots'] LOOP
    EXECUTE format('CREATE POLICY backup_read ON myvault.%I FOR SELECT TO %I USING (true)', t, current_user);
  END LOOP;
END;
$$;
INSERT INTO myvault.schema_migrations(version) VALUES (4);
COMMIT;
