-- Contrôles en lecture seule ; les compteurs sont ceux de la livraison initiale.
SELECT 'Base' AS controle, current_database() AS resultat
UNION ALL SELECT 'Version structure', max(version)::text FROM myvault.schema_migrations
UNION ALL SELECT 'Extensions', count(*)::text FROM myvault.catalog_sets
UNION ALL SELECT 'Cartes', count(*)::text FROM myvault.catalog_cards
UNION ALL SELECT 'Alias', count(*)::text FROM myvault.catalog_aliases
UNION ALL SELECT 'Comptes application', count(*)::text FROM myvault.users
UNION ALL SELECT 'Tables MyVault', count(*)::text FROM pg_tables WHERE schemaname='myvault'
UNION ALL SELECT 'Tables avec isolation active et forcee', count(*)::text
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='myvault' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
UNION ALL SELECT 'Role superutilisateur', rolsuper::text FROM pg_roles WHERE rolname=current_user
UNION ALL SELECT 'Role contourne isolation', rolbypassrls::text FROM pg_roles WHERE rolname=current_user;
