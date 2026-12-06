-- À appliquer avec le propriétaire de myvault_v2.
-- Vitrine de badges : jusqu'à 3 badges choisis par le joueur, affichés sous
-- son pseudo (pour lui et pour ses amis qui voient sa collection). On ne
-- garde que des clés de badges (« f:collector », « s:sv10.5w », « x:vintage ») :
-- les badges eux-mêmes sont calculés à partir de la collection.
BEGIN;
ALTER TABLE myvault.profiles
  ADD COLUMN showcase text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(showcase) <= 3);
INSERT INTO myvault.schema_migrations(version) VALUES (11);
COMMIT;
