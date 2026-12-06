-- À appliquer avec le propriétaire de myvault_v2.
-- Notifications sur le téléphone : les appareils qui ont accepté les
-- notifications (adresse du service de notification du navigateur et clés
-- publiques de l'appareil, aucune donnée de collection).
--
-- - Chaque compte ne voit et ne gère que ses propres appareils.
-- - push_targets(joueur) : les appareils d'un joueur, rendus au serveur
--   seulement si le compte connecté a une demande d'ami ou une amitié avec
--   lui (pour le prévenir d'une demande ou d'une acceptation).
-- - forget_push_subscription(adresse) : retire un appareil (navigateur
--   repris par un autre compte, ou abonnement expiré).
-- - Supprimés avec le compte. Le propriétaire peut les lire pour la
--   sauvegarde.
BEGIN;
CREATE TABLE myvault.push_subscriptions (
  endpoint text PRIMARY KEY CHECK (endpoint ~ '^https://' AND length(endpoint) <= 1000),
  user_id uuid NOT NULL REFERENCES myvault.users(id) ON DELETE CASCADE,
  p256dh text NOT NULL CHECK (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text NOT NULL CHECK (auth ~ '^[A-Za-z0-9_-]{16,44}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON myvault.push_subscriptions(user_id);
ALTER TABLE myvault.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE myvault.push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_devices ON myvault.push_subscriptions
  USING (user_id = myvault.current_user_id())
  WITH CHECK (user_id = myvault.current_user_id());
DO $$
BEGIN
  EXECUTE format('CREATE POLICY backup_read ON myvault.push_subscriptions FOR SELECT TO %I USING (true)', current_user);
  EXECUTE format('CREATE POLICY push_cleanup ON myvault.push_subscriptions FOR DELETE TO %I USING (true)', current_user);
END;
$$;

CREATE FUNCTION myvault.push_targets(target uuid)
RETURNS TABLE (endpoint text, p256dh text, auth text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  SELECT s.endpoint, s.p256dh, s.auth
  FROM myvault.push_subscriptions s
  WHERE s.user_id = target
    AND myvault.current_user_id() IS NOT NULL
    AND target <> myvault.current_user_id()
    AND EXISTS (SELECT 1 FROM myvault.friendships f
      WHERE (f.requester_id = myvault.current_user_id() AND f.addressee_id = target)
         OR (f.addressee_id = myvault.current_user_id() AND f.requester_id = target))
$$;

CREATE FUNCTION myvault.forget_push_subscription(wanted text)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = myvault, pg_catalog
AS $$
  DELETE FROM myvault.push_subscriptions
  WHERE endpoint = wanted AND myvault.current_user_id() IS NOT NULL
$$;

REVOKE ALL ON myvault.push_subscriptions FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.push_targets(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION myvault.forget_push_subscription(text) FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON myvault.push_subscriptions TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.push_targets(uuid) TO myvault_authapp;
GRANT EXECUTE ON FUNCTION myvault.forget_push_subscription(text) TO myvault_authapp;
INSERT INTO myvault.schema_migrations(version) VALUES (10);
COMMIT;
