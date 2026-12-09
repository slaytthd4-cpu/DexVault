-- À appliquer avec le propriétaire de la base.
-- « Envoyer à… » d'une publication du Fil (docs/COMMUNAUTE.md) : un message
-- privé peut porter une publication (post_id), avec ou sans texte.
-- - La publication n'est jamais copiée : à chaque lecture de la conversation,
--   le site la relit avec myvault.post_detail(), donc avec les droits du
--   joueur qui lit (profil visible, blocage, suspension, modération). Si elle
--   n'est plus visible pour lui, la bulle dit seulement « Publication plus
--   disponible ».
-- - Pas de clé étrangère : une publication retirée par son auteur laisse le
--   message en place (bulle « plus disponible »).
-- Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte ou
-- la conversation, comme les autres messages.
BEGIN;

ALTER TABLE myvault.messages ADD COLUMN post_id uuid;
ALTER TABLE myvault.messages DROP CONSTRAINT messages_check;
ALTER TABLE myvault.messages ADD CONSTRAINT messages_check
  CHECK (btrim(body) <> '' OR card_id IS NOT NULL OR post_id IS NOT NULL);

INSERT INTO myvault.schema_migrations(version) VALUES (31);
COMMIT;
