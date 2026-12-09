-- À appliquer avec le propriétaire de la base.
-- Intérieur d'une conversation au niveau de la maquette (docs/COMMUNAUTE.md,
-- « Brique Messagerie ») :
-- - réactions aux messages : un appui long sur une bulle, un emoji parmi
--   ❤️ 😂 😮 😢 🔥 👍 ; une réaction par joueur et par message (la changer
--   remplace l'ancienne). Lisibles par les deux joueurs de la conversation ;
--   on ne réagit que là où l'on peut écrire (myvault.can_send : pas de
--   blocage, demande acceptée) ;
-- - « Vu » : conversation_seen() donne l'heure à laquelle l'autre joueur a
--   lu la conversation, au compte connecté seulement s'il en fait partie.
-- Aucune donnée existante n'est modifiée. Tout est supprimé avec le compte ou
-- le message. Le propriétaire peut tout lire pour la sauvegarde.
BEGIN;

CREATE TABLE myvault.message_reactions (
  message_id uuid NOT NULL REFERENCES myvault.messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (emoji IN ('❤️', '😂', '😮', '😢', '🔥', '👍')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX message_reactions_user_idx ON myvault.message_reactions(user_id);

-- Le compte connecté peut-il réagir à ce message ? Il fait partie de la
-- conversation, peut y écrire, et le message n'est pas masqué.
CREATE FUNCTION myvault.can_react(message uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT coalesce((
    SELECT myvault.current_user_id() IN (c.user_a, c.user_b)
      AND myvault.can_send(c.id)
      AND NOT EXISTS (SELECT 1 FROM myvault.hidden_content h
        WHERE h.kind = 'message' AND h.target_id = m.id)
    FROM myvault.messages m
    JOIN myvault.conversations c ON c.id = m.conversation_id
    WHERE m.id = message
  ), false)
$$;

ALTER TABLE myvault.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.message_reactions FORCE ROW LEVEL SECURITY;
CREATE POLICY reaction_read ON myvault.message_reactions FOR SELECT
  USING (EXISTS (SELECT 1 FROM myvault.messages m
    JOIN myvault.conversations c ON c.id = m.conversation_id
    WHERE m.id = message_id AND myvault.current_user_id() IN (c.user_a, c.user_b)));
CREATE POLICY reaction_write ON myvault.message_reactions
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id()
    AND myvault.can_react(message_id));
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.message_reactions FOR SELECT TO %I USING (true)', current_user);
END;
$$;
REVOKE ALL ON myvault.message_reactions FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON myvault.message_reactions TO myvault_authapp;

-- Heure de lecture de la conversation par l'autre joueur (« Vu »).
CREATE FUNCTION myvault.conversation_seen(conversation uuid)
RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT them.read_at
  FROM myvault.conversations c
  JOIN myvault.conversation_members them ON them.conversation_id = c.id
    AND them.user_id = CASE WHEN c.user_a = myvault.current_user_id()
      THEN c.user_b ELSE c.user_a END
  WHERE c.id = conversation
    AND myvault.current_user_id() IN (c.user_a, c.user_b)
    AND NOT myvault.blocked_with(them.user_id)
$$;
REVOKE ALL ON FUNCTION myvault.conversation_seen(uuid), myvault.can_react(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION myvault.conversation_seen(uuid), myvault.can_react(uuid) TO myvault_authapp;

INSERT INTO myvault.schema_migrations(version) VALUES (28);
COMMIT;
