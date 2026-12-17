-- À appliquer avec le propriétaire de la base, après la 044.
-- (042 à 044 existent sur des branches publiées sur le site d'essai : 042
-- mentions, 043 boosters, 044 niveaux ; cette migration ne dépend d'aucune.)
--
-- Fil de l'Espace Commu : les publications d'un nouveau compte n'y
-- apparaissaient pour personne. À l'inscription, le profil prenait la valeur
-- par défaut de la migration 017, « Abonnés » (abonnés réciproques
-- seulement), et le premier lancement gardait ce choix.
--
-- Désormais, un nouveau profil est visible des joueurs DexVault connectés
-- (« Joueurs DexVault » dans ☰ Paramètres → Confidentialité → Qui peut voir
-- mon profil ?). Le joueur peut toujours repasser en « Abonnés ».
-- Aucune donnée n'est modifiée : les profils existants gardent leur choix.
BEGIN;

ALTER TABLE myvault.profiles ALTER COLUMN profile_visibility SET DEFAULT 'players';

INSERT INTO myvault.schema_migrations(version) VALUES (45);
COMMIT;
