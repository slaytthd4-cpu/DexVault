-- À appliquer avec le propriétaire de myvault_v2.
-- Profil du joueur (préparation des amis) : pseudo unique, avatar (une carte du
-- catalogue), réglage « Qui peut voir ma collection ? » et choix de montrer la
-- valeur. Pour l'instant, chaque compte ne voit et ne modifie que son propre
-- profil (sécurité par ligne forcée) : rien n'est encore visible des autres.
-- Le propriétaire peut lire les profils pour la sauvegarde. Supprimé avec le
-- compte. Le site peut aussi changer le nom affiché du compte.
BEGIN;
CREATE TABLE myvault.profiles (
  user_id uuid PRIMARY KEY REFERENCES myvault.users(id) ON DELETE CASCADE,
  handle text UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,20}$'),
  avatar_card_id text CHECK (
    avatar_card_id IS NULL OR (length(avatar_card_id) <= 120
      AND avatar_card_id ~ '^[A-Za-z0-9]([A-Za-z0-9._!-]|%3F)*$'
      AND position('..' IN avatar_card_id) = 0)
  ),
  collection_visibility text NOT NULL DEFAULT 'private'
    CHECK (collection_visibility IN ('private', 'friends', 'link')),
  show_value boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE myvault.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY account_isolation ON myvault.profiles
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.profiles FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.profiles FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.profiles TO myvault_authapp;
GRANT UPDATE (display_name) ON myvault.users TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (7);
COMMIT;
