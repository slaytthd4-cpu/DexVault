-- À appliquer avec le propriétaire de la base.
-- Anciens « j'aime » (audit du 9 décembre 2026, I5) : la migration 023 a donné
-- à tous les j'aime déjà là la date du jour où elle a été appliquée. Sur
-- dexvault.fr, elle passera en même temps que celle-ci : sans correction, la
-- cloche montrerait d'un coup tous les anciens j'aime comme « Nouveau ».
-- Les j'aime datés exactement de l'instant de cette transaction (ceux que 023
-- vient de dater, puisque toutes les migrations du passage tournent en une
-- seule transaction) prennent la date de leur publication : ils sortent ainsi
-- des « Nouveau » et des 30 derniers jours. Sur une base où 023 est déjà
-- passée avant (site d'essai), aucun j'aime n'a cette date : rien ne change.
BEGIN;

UPDATE myvault.post_likes l
SET created_at = least(p.created_at, l.created_at)
FROM myvault.posts p
WHERE p.id = l.post_id AND l.created_at = now();

INSERT INTO myvault.schema_migrations(version) VALUES (40);
COMMIT;
