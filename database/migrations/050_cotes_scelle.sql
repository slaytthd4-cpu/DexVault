-- À appliquer avec le propriétaire de la base.
-- Cotes du scellé (demande d'Evan du 24 décembre 2026) : Cardmarket ne donne
-- aucune moyenne passée pour les boosters, displays et coffrets. DexVault note
-- donc chaque jour la cote de tous ces produits, pour dessiner leur courbe.
-- Une ligne par jour : { "numéro Cardmarket": cote en centimes }. Ce sont des
-- prix publics, sans lien avec un joueur. Aucune donnée existante n'est
-- modifiée : les produits scellés d'un joueur sont dans sa collection.
BEGIN;

CREATE TABLE myvault.sealed_quotes (
  day date PRIMARY KEY,
  quotes jsonb NOT NULL CHECK (jsonb_typeof(quotes) = 'object'),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON myvault.sealed_quotes FROM PUBLIC;
-- Écrit en toutes lettres : la remise des droits de la beta le rejoue.
GRANT SELECT, INSERT, UPDATE ON myvault.sealed_quotes TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (50);
COMMIT;
