-- À appliquer avec le propriétaire de la base.
-- Retrait des Combats et de L'Aventure (décision du 6 décembre 2026) : leurs
-- tables sont supprimées avec leur contenu (parties en cours, progression).
-- Aucune autre donnée n'est touchée.
BEGIN;
DROP TABLE myvault.duels;
DROP TABLE myvault.adventures;
INSERT INTO myvault.schema_migrations(version) VALUES (20);
COMMIT;
