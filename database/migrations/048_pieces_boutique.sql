-- À appliquer avec le propriétaire de la base, après la 047 (récompenses).
-- Pièces et Boutique (demande d'Evan, 18 décembre 2026) : chaque XP gagnée
-- (objectifs du jour, série, badges) rapporte autant de pièces, et les
-- pièces achètent les boosters de thème, les cadres et les couvertures dans
-- la Boutique. Les pièces sont gratuites : elles ne s'achètent jamais avec de
-- l'argent. Les prix sont dans server/boutique.cjs. Les joueurs partent de
-- 0 pièce ; ce qu'ils ont déjà gagné reste gagné. Aucune donnée existante
-- n'est modifiée.
BEGIN;

-- Solde de pièces du joueur.
ALTER TABLE myvault.player_xp
  ADD COLUMN coins integer NOT NULL DEFAULT 0 CHECK (coins >= 0);

-- Achats de la Boutique (« booster », « frame:holo-or », « cover:johto »),
-- gardés pour savoir ce qui a été acheté et à quel prix.
CREATE TABLE myvault.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  item text NOT NULL CHECK (item ~ '^(booster|(frame|cover):[a-z0-9-]{1,40})$'),
  price integer NOT NULL CHECK (price > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchases_user ON myvault.purchases(user_id);

ALTER TABLE myvault.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.purchases FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON myvault.purchases
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.purchases FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.purchases FROM PUBLIC;
-- Écrit en toutes lettres : la remise des droits de la beta le rejoue.
GRANT SELECT, INSERT ON myvault.purchases TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (48);
COMMIT;
