-- À appliquer avec le propriétaire de la base.
-- Valeur du scellé à part de celle de la collection (demande d'Evan du
-- 24 décembre 2026) : chaque point du jour garde les deux, pour dessiner deux
-- courbes. Vide (NULL) pour les jours d'avant : aucun point existant ne change.
-- Les droits et la sécurité par ligne de la table s'appliquent à la colonne.
BEGIN;

ALTER TABLE myvault.value_history
  ADD COLUMN sealed_cents bigint CHECK (sealed_cents >= 0);

INSERT INTO myvault.schema_migrations(version) VALUES (51);
COMMIT;
