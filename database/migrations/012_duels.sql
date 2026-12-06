-- À appliquer avec le propriétaire de myvault_v2.
-- Duels entre amis (docs/COMBATS.md, étape 4).
--
-- - Un duel lie deux comptes : celui qui défie (challenger) et l'ami défié.
-- - Seuls les deux joueurs voient et modifient leur duel. Le serveur garde
--   l'état complet (équipes, choix secrets, moteur) et n'envoie à chacun que
--   ce qu'il a le droit de voir.
-- - On ne peut défier qu'un ami accepté, et un seul duel ouvert par paire.
-- - Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte.
--   Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;
CREATE TABLE myvault.duels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenger_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  opponent_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'invited'
    CHECK (status IN ('invited', 'teams', 'battle', 'over', 'declined', 'cancelled', 'expired')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(state) < 200000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (challenger_id <> opponent_id)
);
CREATE INDEX duels_challenger_idx ON myvault.duels(challenger_id, updated_at DESC);
CREATE INDEX duels_opponent_idx ON myvault.duels(opponent_id, updated_at DESC);
-- Un seul duel ouvert (invitation, choix des équipes ou combat) par paire de joueurs.
CREATE UNIQUE INDEX duels_open_pair_idx ON myvault.duels
  (LEAST(challenger_id, opponent_id), GREATEST(challenger_id, opponent_id))
  WHERE status IN ('invited', 'teams', 'battle');

ALTER TABLE myvault.duels ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.duels FORCE ROW LEVEL SECURITY;
CREATE POLICY duel_read ON myvault.duels FOR SELECT
  USING (myvault.current_user_id() IN (challenger_id, opponent_id));
-- Défier : seulement soi-même comme challenger, et seulement un ami accepté.
CREATE POLICY duel_invite ON myvault.duels FOR INSERT
  WITH CHECK (
    challenger_id = myvault.current_user_id()
    AND status = 'invited'
    AND EXISTS (SELECT 1 FROM myvault.friendships f
      WHERE f.status = 'accepted'
        AND LEAST(f.requester_id, f.addressee_id) = LEAST(challenger_id, opponent_id)
        AND GREATEST(f.requester_id, f.addressee_id) = GREATEST(challenger_id, opponent_id))
  );
CREATE POLICY duel_play ON myvault.duels FOR UPDATE
  USING (myvault.current_user_id() IN (challenger_id, opponent_id))
  WITH CHECK (myvault.current_user_id() IN (challenger_id, opponent_id));
CREATE POLICY duel_forget ON myvault.duels FOR DELETE
  USING (myvault.current_user_id() IN (challenger_id, opponent_id));

DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.duels FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.duels FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.duels TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (12);
COMMIT;
